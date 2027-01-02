// 카메라 화면을 받아 물건이 붙어 있을 자세를 알려 줍니다. 같은 파일을 두 개 띄웁니다.
//   따라가기(track): 화면마다 점을 따라가 자세를 냄. 매 화면 답하므로 늘 가벼워야 합니다.
//   알아보기(look): 특징점을 뽑아 지도와 맞추는 무거운 일. 따라가기 워커가 화면을 넘겨줍니다.
// 사진은 이 폰 밖으로 나가지 않습니다.
import { toGray, extract, spotScore, packKey, unpackKey, mul3 } from '/treasure/vision.mjs';
import { Tracker, pyramid, sharpness, corners, relocate, polish, buildMap, viewGap, upAngle, expR, logR, mulPose, invPose, toCam, camCenter, tapHeight, regroundBy, movePose, TURNS, solid } from '/treasure/track.mjs';
import { intrinsics, upInCamera, upForPitch, tr3 } from '/treasure/pose.mjs';

const FLIP = [1, 0, 0, 0, -1, 0, 0, 0, -1];
const turnOf = (A, B) => mul3(mul3(FLIP, mul3(tr3(B), A)), FLIP); // 센서로 본 A → B 회전(카메라 좌표)
const upOf = (C, wall) => (C ? upInCamera(C) : upForPitch(wall ? 5 : 45));
const SHELF = 0.6; // 선반은 앞뒤로 물건이 섞여 있어 둘레 점들의 깊이가 잘 모일 때만 믿음
const AXIS = [0, 0, 1]; // 물건이 놓인 면(또는 선반 앞면)의 법선. 지도의 z 축
const NEED = 14, STRONG = 38, CAPS = 14;
export const enough = (n, tried) => n >= NEED + tried * 0.005;
let port = null, role = 'track';

// ==================== 따라가기 ====================
const T = new Tracker();
const hist = new Map(); // seq -> { pyr, C, P }
let last = null, lastC = null, up = [0, 0, 1], wall = false;
let hide = null; // { caps, lastCap, sharp, warn }
let lock = null; // { id, sure, at(마지막으로 지도와 맞은 때), weak }
let ids = [], looking = 0, lookAt = 0, lookMs = 0, clock = 0;
let ease = null; // 자세가 바뀔 때 튀지 않게 천천히 옮기는 몫
let sizes = {}, seenBox = null, hops = 0; // 물건 크기, 물건을 가린 것이 있는지, 자리를 크게 옮긴 횟수(화면은 사라졌다가 새 자리에서 다시 나타남)

// ---------- 방향 센서 시간 맞추기 ----------
// 카메라 화면은 센서 값보다 늦게 도착합니다(폰마다 30~120ms). 화면으로 푼 회전과 센서 회전을 견줘 그 차이를 알아냅니다
const imu = [], LAGS = Array.from({ length: 13 }, (_, i) => i * 14);
let lag = 50, score = null, scored = 0;
function dirAt(t) {
  const n = imu.length;
  if (!n) return null;
  if (t >= imu[n - 1].t) return imu[n - 1].C;
  let i = n - 1; while (i > 0 && imu[i - 1].t > t) i--;
  if (i === 0) return imu[0].C;
  const a = imu[i - 1], b = imu[i], k = (t - a.t) / Math.max(1, b.t - a.t), r = logR(mul3(b.C, tr3(a.C)));
  return Math.hypot(...r) > 0.5 ? b.C : mul3(expR(r[0] * k, r[1] * k, r[2] * k), a.C);
}
function learnLag(Rv, t0, t1) { // Rv: 화면으로 푼 두 화면 사이 회전
  const v = logR(Rv), s = Math.hypot(...v);
  if (s < 0.006 || s > 0.3 || t1 - t0 > 120 || imu.length < 8 || imu[0].t > t0 - 170) return;
  score ||= new Float64Array(LAGS.length); scored++;
  LAGS.forEach((l, i) => { const a = dirAt(t0 - l), b = dirAt(t1 - l), e = logR(mul3(Rv, tr3(turnOf(a, b)))); score[i] = score[i] * 0.985 + Math.min(4e-4, e[0] * e[0] + e[1] * e[1] + e[2] * e[2]); });
  if (scored > 12) { let b = 0; for (let i = 1; i < LAGS.length; i++) if (score[i] < score[b]) b = i; lag += (LAGS[b] - lag) * 0.15; }
}

function blend(E, k) { const r = logR(E.R); return { R: expR(r[0] * k, r[1] * k, r[2] * k), t: E.t.map((v) => v * k) }; }
function shown(dt) { // 화면에 그릴 자세
  if (!ease) return T.P;
  ease.k *= Math.exp(-dt / ease.tau);
  if (ease.k < 0.02) { ease = null; return T.P; }
  return mulPose(blend(ease.E, ease.k), T.P);
}
function frame(m) {
  const t0 = performance.now(), dt = Math.min(200, m.t - clock); clock = m.t;
  const K = intrinsics(m.w, m.h), pyr = pyramid(toGray(new Uint8ClampedArray(m.rgba), m.w, m.h));
  if (m.turns?.length) { imu.push(...m.turns); while (imu.length > 40 && imu[0].t < m.t - 600) imu.shift(); }
  const C = m.C && imu.length ? dirAt(m.t - lag) : m.C, was = T.P, wasT = last?.t;
  const D = lastC && C ? turnOf(lastC, C) : null, spin = D ? Math.hypot(...logR(D)) : 0, grav = C && (hide || lock?.g) ? { map: up, cam: upInCamera(C), s: 0.03 + spin * 0.6 } : null;
  let ok = false;
  if (last && last.w !== m.w) { T.reset(); if (!hide) lock = null; ease = null; hist.clear(); looking = 0; } // 폰을 눕히거나 세움: 처음부터 다시 찾음
  if (T.P && last && last.w === m.w) {
    ok = Boolean(T.step(pyr, K, { D, grav, C }));
    if (ok) { T.refill(K, hide ? 130 : 105); if (C && m.turns && T.stat.inl > 35 && was) learnLag(mul3(T.P.R, tr3(was.R)), wasT, m.t); }
    else if (T.lost > 15) { T.reset(); if (lock) lock = null; ease = null; }
  } else T.prev = pyr;
  last = { t: m.t, w: m.w, h: m.h, K, pyr, C, seq: m.seq }; lastC = C;
  hist.set(m.seq, { pyr, C, P: ok ? T.P : null, K });
  for (const k of hist.keys()) if (k < m.seq - 24 && k !== looking) hist.delete(k);
  if (hide && ok) gather(K, pyr, C, m.t);
  // 알아보기 워커가 놀고 있으면 지금 화면을 보냄. 잘 따라가는 중이면 가끔만(발열)
  if (!looking && port) {
    const idle = hide ? !ok : ids.length > 0; // 숨기는 중에는 놓쳤을 때만(끝낼 때 한꺼번에 맞춤)
    const wait = hide ? 120 : !ok || !lock ? m.rest || 90 : lock.sure < 2 ? 60 : lock.miss ? 90 : lock.thin ? 140 : 420; // thin: 물건 둘레가 아직 확인되지 않음
    // 찾는 동안은 일한 시간의 40%쯤을 쉬고, 너무 빨리 돌려 번진 화면은 건너뜁니다(발열)
    if (idle && m.t - lookAt > Math.max(wait, lookMs * 1.6) && (spin < 0.055 || m.t - lookAt > (lock ? 600 : 260))) { looking = m.seq; lookAt = m.t; port.postMessage({ type: 'look', seq: m.seq, img: { ...pyr[0], data: pyr[0].data.slice() }, C, near: ok ? T.P : null, lost: Boolean(lock?.miss), id: lock?.id, ids, hide: Boolean(hide), up, wall }); }
  }
  const age = lock ? m.t - lock.at : 1e9, spot = hide || !lock || !ok ? null : around(K);
  postMessage({
    type: 'pose', seq: m.seq, P: T.P && T.lost < 15 ? settleHide(shown(dt)) : null, ok, id: hide ? 'me' : lock?.id ?? null, sure: hide ? 2 : lock?.sure || 0, age, q: T.quality, near: spot ? spot.near : 0, cover: Boolean(spot?.cover), box: spot?.box, hops,
    count: hide ? hide.caps.length : 0, span: hide ? hide.span : 0, h: hide ? hide.h : 0, warn: hide?.warn || '', stat: T.stat, C, lag: Math.round(lag), ms: performance.now() - t0
  });
}
/** 물건 둘레의 지도 점이 지금 화면에서 정말 따라오고 있는지. 먼 벽만 보고 어림한 자리는 화면에 들어올 때 어긋나 있을 수 있어 믿지 않습니다 */
function around(K) {
  const o = toCam(T.P, [0, 0, 0]), s = sizes[lock.id] || 0.3; let near = 0, box = 0, out = 0;
  if (o[2] < 0.05) { lock.thin = false; return { near: 0 }; }
  const u = K.cx + (K.f * o[0]) / o[2], v = K.cy + (K.f * o[1]) / o[2], r = Math.max(34, ((K.f * s) / o[2]) * 0.62), cv = v - r * 0.75;
  for (const p of T.pts) if (p.fixed) {
    if (p.bad < 1 && p.X[0] ** 2 + p.X[1] ** 2 + p.X[2] ** 2 < lock.R * lock.R) near++;
    if (Math.abs(p.u - u) < r && Math.abs(p.v - cv) < r * 1.15) box++; else out++;
  }
  // 물건이 있는 네모 안의 점만 한꺼번에 사라지면 누가 앞을 지나가는 것
  const B = seenBox;
  if (B && B.id === lock.id && B.box >= 7) B.cover = B.cover ? box < B.box * 0.55 : box < B.box * 0.4 && out > B.out * 0.5;
  lock.thin = near < 6 && u > -40 && v > -40 && u < K.w + 40 && v < K.h + 40;
  return { near, cover: B?.id === lock.id && B.cover, box, out };
}
/** 숨기는 중: 깊이를 알아낼수록 물건 바닥을 진짜 면 높이로 조금씩 옮겨 그립니다(지도는 끝낼 때 같은 방법으로 고침) */
function settleHide(P) {
  if (!hide || !P) return P;
  if (++hide.n % 4 === 0 && T.pts.length) {
    const h = tapHeight(hide.caps[0].P, last.K, T.pts.filter((p) => p.s2 && p.ok > 5 && Math.sqrt(p.s2) < p.rho * 0.06).map((p) => ({ X: p.X, n: 3 })), AXIS, wall ? SHELF : 0.3);
    if (h != null) hide.want = h;
  }
  hide.h += (hide.want - hide.h) * 0.08;
  const g = regroundBy(hide.caps[0].P, AXIS, hide.h);
  return g ? movePose(P, g) : P;
}
/** 숨기는 중: 새 각도·거리에서 또렷한 화면을 담음 */
function gather(K, pyr, C, now) {
  const sh = sharpness(pyr[0]); hide.sharp = Math.max(hide.sharp * 0.99, sh);
  const h = hide.caps, gap = h.length < 4 ? 5.5 : 7.5;
  if (h.length < CAPS && now - hide.lastCap > 150 && sh > hide.sharp * 0.72 && T.stat.inl > 20 && h.every((k) => { const g = viewGap(k.P, T.P); return g.deg > gap || g.zoom > 0.17; })) {
    h.push({ P: T.P }); hide.lastCap = now; hide.span = Math.max(hide.span, viewGap(h[0].P, T.P).deg);
    port.postMessage({ type: 'cap', img: { ...pyr[0], data: pyr[0].data.slice() }, P: T.P, C, wall, tr: T.tracks() });
  }
  if (h.length > 2) hide.warn = crowded(K);
}
/** 물건 자리에 이미 다른 것이 있거나, 앞을 가리는 것이 있는지(깊이를 알아낸 점으로만 판단) */
function crowded(K) {
  const s = hide.size, flat = !wall, o = camCenter(T.P), far = Math.hypot(...o);
  let inside = 0, front = 0;
  const top = toCam(T.P, flat ? [0, 0, s] : [0, s, 0]), bot = toCam(T.P, [0, 0, 0]);
  const w = (s * 0.4) / bot[2], x = bot[0] / bot[2], y0 = Math.min(top[1] / top[2], bot[1] / bot[2]), y1 = Math.max(top[1] / top[2], bot[1] / bot[2]);
  for (const p of T.pts) {
    if (!p.s2 || p.ok < 6 || Math.sqrt(p.s2) > p.rho * 0.05) continue;
    const X = p.X, h = flat ? X[2] : X[1], r = flat ? Math.hypot(X[0], X[1]) : Math.hypot(X[0], X[2] - s * 0.3);
    if (r < s * 0.36 && h > s * 0.22 && h < s * 0.95) inside++;
    const c = toCam(T.P, X), u = c[0] / c[2], v = c[1] / c[2];
    if (Math.abs(u - x) < w && v > y0 && v < y1 && Math.hypot(X[0] - o[0], X[1] - o[1], X[2] - o[2]) < far - s * 0.8) front++;
  }
  return front >= 5 ? 'front' : inside >= 5 ? 'inside' : '';
}
// 지도의 방위: 한 번 제대로 본 뒤에는 방향 센서로 '지도가 어느 쪽을 보고 있는지' 압니다. 다른 벽에 걸린 똑같은 그림에 맞으면 방위가 달라 걸러집니다
const north = new Map(); // id -> { a, w, at }
function heading(P, C) { const M = mul3(mul3(C, FLIP), P.R); return Math.atan2(M[6], M[0]); }
function astray(id, P, C, r) {
  const q = C && north.get(id); if (!q || q.w < 3) return false;
  const d = Math.abs(Math.atan2(Math.sin(heading(P, C) - q.a), Math.cos(heading(P, C) - q.a)));
  if (d < 0.35 + (clock - q.at) * 2e-6) return false; // 센서는 1분에 몇 도씩 흐르므로 오래될수록 너그럽게
  if (r.n >= 60 && r.n >= r.tried * 0.06) { north.delete(id); return false; } // 지도와 아주 잘 맞으면 센서 쪽이 틀린 것
  return true;
}
function bearing(id, P, C) { if (!C) return; const a = heading(P, C), q = north.get(id); if (!q) north.set(id, { a, w: 1, at: clock }); else { q.a += Math.atan2(Math.sin(a - q.a), Math.cos(a - q.a)) * 0.2; q.w++; q.at = clock; } }
function answer(r) { // 알아보기 결과. 그동안 지나간 화면을 건너뛰어 지금 화면에 붙임
  const h = hist.get(r.seq); looking = 0; lookMs += (Math.min(400, r.ms) - lookMs) * 0.3;
  if (r.id != null && !hide && !ids.includes(r.id)) return;
  if (!h || !last || Boolean(hide) !== r.hide) return;
  const following = T.P && !T.lost && (hide || lock);
  if (r.ok && !hide && astray(r.id, r.P, h.C, r)) r.ok = false;
  if (!r.ok) {
    if (lock && following && r.near) { lock.miss = (lock.miss || 0) + 1; if (lock.miss > 1 && (lock.sure < 2 || (lock.miss > 3 && clock - lock.at > 1200))) { // 따라가고는 있지만 지도와 계속 안 맞음: 버리고 처음부터 찾음
       lock = null; T.reset(); T.prev = last.pyr; ease = null; } }
    return;
  }
  const other = !hide && lock && lock.id !== r.id, sound = hide || solid(r.n, r.tried);
  // 자신 있게 보여 주던 자리를 희미한 근거로 옮기지 않음
  if (!hide && lock && lock.sure >= 2 && following && !r.near && !sound) return;
  if (other && lock.sure >= 2 && r.n < STRONG) return;
  if (other) { T.reset(); T.prev = last.pyr; ease = null; }
  if (!hide && lock && (!following || other)) lock.sure = 0; // 놓쳤다가 다시 찾은 것은 처음부터 다시 확인
  const before = following && !other ? shown(0) : null;
  const D = h.C && last.C ? turnOf(h.C, last.C) : null;
  if (!T.relock({ P: r.P, list: r.list, pyr: h.pyr, pose: h.P, C: h.C }, last.K, last.pyr, { D, grav: last.C && r.g ? { map: r.up, cam: upInCamera(last.C), s: 0.03 } : null })) return;
  up = r.up;
  if (!hide) {
    if (!lock || other) lock = { id: r.id, sure: 0 };
    // 닮은 곳에 잠깐 맞은 것일 수 있으니, 근거가 충분할 때만 믿음을 쌓음. 몇 번 봐도 그대로면 버리고 처음부터
    lock.sure += !sound ? 0 : r.n >= STRONG && r.n >= r.tried * 0.035 ? 2 : 1; lock.weak = sound ? 0 : (lock.weak || 0) + 1; lock.R = r.R || 1.2;
    if (lock.sure < 2 && lock.weak > 5) { lock = null; T.reset(); T.prev = last.pyr; ease = null; return; }
    if (lock.sure >= 2 && sound) bearing(r.id, r.P, h.C);
    lock.n = r.n; lock.at = clock; lock.miss = sound ? 0 : 1; lock.g = r.g;
  }
  if (before) { // 새 자세와 지금 그리던 자세의 차이를 0.25초에 걸쳐 없앰
    const E = mulPose(before, invPose(T.P)), a = toCam(before, [0, 0, 0]), b = toCam(T.P, [0, 0, 0]), px = last.K.f * Math.hypot(a[0] / a[2] - b[0] / b[2], a[1] / a[2] - b[1] / b[2]);
    ease = px < last.K.w * 0.12 && a[2] > 0 && b[2] > 0 ? { E, k: 1, tau: px > last.K.w * 0.05 ? 90 : 200 } : null;
    if (!ease) { hops++; if (lock) lock.sure = Math.min(lock.sure, 1); } // 멀리 옮겨야 하면 미끄러지지 않고 사라졌다가 새 자리에
  }
  if (!hide) { const a = around(last.K); if (!following || !seenBox?.cover || a.box >= 7 || clock - seenBox.at > 1300) seenBox = { id: lock.id, box: a.box || 0, out: a.out || 0, cover: false, at: clock }; }
}

// ==================== 알아보기 ====================
const maps = new Map(); // id -> { keys, up, g(중력 기준인지), wall }
let caps = [], temp = null, turn = 0, spinAt = 0;
const LIVE = 850, KEY = 800;
function look(m) {
  const t0 = performance.now(), K = intrinsics(m.img.w, m.img.h), cam = upOf(m.C, m.wall), live = extract(m.img, LIVE, 14, upAngle(K, cam), m.hide ? 0 : 1);
  const raws = []; let out = null;
  const one = (id, map, near, budget, live0 = live) => {
    const n = map.keys.length, start = map.at || 0, order = Array.from({ length: n }, (_, i) => (start + i) % n);
    if (map.hit != null) { order.splice(order.indexOf(map.hit), 1); order.unshift(map.hit); }
    if (live0 === live) map.at = (start + budget) % n;
    const g = m.C && map.g ? { map: map.up, cam, s: 0.035 } : null;
    const r = relocate(map.keys, live0, K, { grav: g, near, order, budget, need: NEED });
    r.ok = r.ok && enough(r.n, r.tried);
    map.hit = r.ok ? r.k ?? map.hit : null;
    raws.push({ id, m: r.m, raw: r.raw, ok: r.ok });
    if (r.ok && (!out || r.n > out.n)) out = { ok: true, id, P: r.P, n: r.n, tried: r.tried, sound: solid(r.n, r.tried), R: map.R, list: spread(r.list, 110), up: map.up, g: Boolean(g) };
    return r.ok;
  };
  if (m.hide) {
    if (caps.length > 3 && (!temp || caps.length - temp.fit > 2)) { // 담은 화면끼리 한꺼번에 맞춰 자세를 고쳐 둠
      const c = caps.map((x) => ({ ...x })), keys = polish(c, K, { flat: false, rounds: 1 });
      caps.forEach((x, i) => { x.P = c[i].P; }); temp = { n: caps.length, fit: caps.length, keys };
    } else if (caps.length > 1 && (!temp || (temp.n !== caps.length && !m.near))) temp = { n: caps.length, fit: temp?.fit || 0, keys: buildMap(caps, K, 320, 500, 4) };
    else if (caps.length === 1 && !temp) temp = { n: 1, fit: 0, keys: [flatKey(caps[0], K)] };
    if (temp) { const t = { keys: temp.keys, up: m.up, g: Boolean(m.C) }; one('me', t, m.near, 5); }
  } else {
    // 따라가던 것을 먼저, 남는 힘으로 다른 물건을 돌아가며
    const want = m.ids.filter((i) => maps.has(i));
    let left = 5;
    if (m.id != null && want.includes(m.id)) { if (one(m.id, maps.get(m.id), m.near, 4) && out.sound) left = m.near && want.length > 1 ? 2 : 0; else left = 2; }
    const rest = want.filter((i) => i !== m.id);
    for (let k = 0; k < rest.length && left > 0 && !(out && out.n > 40); k++) { const id = rest[(turn + k) % rest.length], b = Math.min(left, rest.length > 2 ? 2 : 4); one(id, maps.get(id), null, b); left -= b; }
    turn += 2;
    // 숨긴 쪽의 옆이나 맞은편에서 바닥·책상 무늬를 보는 경우
    if (!out?.sound && (!m.near || out || m.lost) && want.length) {
      const id = m.id != null && want.includes(m.id) ? m.id : want[turn % want.length], map = maps.get(id), k = map.spin ?? (spinAt = (spinAt + 1) % TURNS.length);
      one(id, map, null, 3, live.again(upAngle(K, cam, TURNS[k]))); map.spin = out?.id === id && out.sound ? k : null; // 맞은 방향은 다음에도 먼저
    }
  }
  port.postMessage({ type: 'answer', ms: performance.now() - t0, seq: m.seq, hide: m.hide, near: Boolean(m.near), ...(out || { ok: false, id: m.id ?? null }) });
  if (!m.hide) postMessage({ type: 'seen', raws, features: live.n, ms: performance.now() - t0 });
}
function spread(list, n) { // 화면에 고르게 퍼진 점만
  const cell = 26, got = new Map();
  for (const p of [...list].sort((a, b) => a.d - b.d)) { const k = ((p.v / cell) | 0) * 100 + ((p.u / cell) | 0), c = got.get(k) || []; if (c.length < 2) { c.push(p); got.set(k, c); } }
  return [...got.values()].flat().slice(0, n);
}
/** 아직 한 장뿐일 때: 물건 면 위에 있다고 친 점들 */
function flatKey(c, K) {
  const o = camCenter(c.P), Rt = tr3(c.P.R), keep = [], X = [];
  for (let i = 0; i < c.f.n; i++) { const a = (c.f.pts[2 * i] - K.cx) / K.f, b = (c.f.pts[2 * i + 1] - K.cy) / K.f, d = [0, 1, 2].map((k) => Rt[k * 3] * a + Rt[k * 3 + 1] * b + Rt[k * 3 + 2]), l = -o[2] / d[2]; if (l > 0 && l < 6) { keep.push(i); X.push(o[0] + d[0] * l, o[1] + d[1] * l, 0); } }
  const desc = new Uint32Array(keep.length * 8), pts = new Float32Array(keep.length * 2);
  keep.forEach((a, q) => { desc.set(c.f.desc.subarray(a * 8, a * 8 + 8), q * 8); pts[2 * q] = c.f.pts[2 * a]; pts[2 * q + 1] = c.f.pts[2 * a + 1]; });
  return { f: { n: keep.length, desc, pts }, X: Float32Array.from(X), P: c.P };
}
function addCap(m) {
  const K = intrinsics(m.img.w, m.img.h), f = extract(m.img, KEY, 14, upAngle(K, upOf(m.C, m.wall)));
  if (m.first) { caps = []; temp = null; }
  caps.push({ f, P: m.P, K, tr: m.tr, cam: upOf(m.C, m.wall), g: Boolean(m.C) });
  if (m.first) postMessage({ type: 'spot', score: spotScore(f, m.u, m.v) });
}
function finish(m) { // 지도를 다듬고, 담은 화면을 하나씩 빼고 다시 찾아 봐서 얼마나 잘 찾아질지 스스로 시험
  const t0 = performance.now(), K = caps[0]?.K;
  if (caps.length < 3) { postMessage({ type: 'map', keys: null }); return; }
  let shift = 0, map = polish(caps, K, { up: AXIS, need: m.up[2] === 1 ? 0.3 : SHELF, live: m.h });
  shift = map.shift; map = map.map((k, i) => ({ ...k, i })).filter((k) => k.f.n >= 30);
  let hit = 0, tries = 0;
  map.forEach((k, i) => {
    const others = map.filter((_, j) => j !== i), c = caps[k.i];
    if (!others.length) return;
    const order = others.map((_, j) => j).sort((a, b) => viewGap(others[a].P, c.P).deg - viewGap(others[b].P, c.P).deg);
    const r = relocate(others, c.f, K, { grav: c.g ? { map: m.up, cam: c.cam, s: 0.035 } : null, order, budget: 2 });
    // 되풀이 무늬에서는 엉뚱한 칸에 맞기도 하므로 자세까지 같아야 성공
    const a = toCam(c.P, [0, 0, 0]), b = r.ok && toCam(r.P, [0, 0, 0]);
    tries++; if (r.ok && enough(r.n, r.tried) && viewGap(r.P, c.P).deg < 5 && Math.hypot(a[0] / a[2] - b[0] / b[2], a[1] / a[2] - b[1] / b[2]) * K.f < K.w * 0.07) hit++;
  });
  // 보낼 화면: 서로 가장 다른 각도부터
  const pick = map.length ? [map[0]] : [];
  while (pick.length < Math.min(m.max, map.length)) { let b = null, bs = -1; for (const k of map) { if (pick.includes(k)) continue; const s = Math.min(...pick.map((p) => { const g = viewGap(p.P, k.P); return g.deg + g.zoom * 40; })) + Math.min(10, k.f.n / 30); if (s > bs) { bs = s; b = k; } } pick.push(b); }
  const keys = pick.map((k) => packKey(k.f.n > m.features ? { ...k, f: { ...k.f, n: m.features } } : k));
  postMessage({ type: 'map', keys: keys.length ? keys : null, hit, tries, shift, live: m.h, points: map.reduce((a, k) => a + k.f.n, 0), ms: performance.now() - t0 });
}

/** 물건 둘레로 칠 거리: 가장 가까운 지도 점 마흔 개가 들어오는 만큼(0.8~2.2) */
function reach(keys) { const d = keys.flatMap((k) => Array.from({ length: k.f.n }, (_, i) => Math.hypot(k.X[3 * i], k.X[3 * i + 1], k.X[3 * i + 2]))).sort((a, b) => a - b); return Math.max(0.8, Math.min(2.2, d[Math.min(d.length - 1, 40 * keys.length)] || 1.2)); }

// ==================== 받기 ====================
onmessage = ({ data: m }) => {
  if (m.type === 'role') {
    role = m.role; port = m.port;
    port.onmessage = ({ data }) => { if (data.type === 'answer') answer(data); else if (data.type === 'look') look(data); else if (data.type === 'cap') addCap(data); };
    return;
  }
  if (role === 'look') {
    if (m.type === 'load') { const keys = m.keys.map(unpackKey).filter(Boolean); if (keys.length) maps.set(m.id, { keys, up: m.up || [0, 0, 1], g: m.g !== false, R: reach(keys) }); }
    else if (m.type === 'clear') maps.clear();
    else if (m.type === 'finish') finish(m);
    return;
  }
  if (m.type === 'frame') frame(m);
  else if (m.type === 'begin') { // 방금 보여 준 화면에 물건을 놓음
    const h = hist.get(m.seq); if (!h) { postMessage({ type: 'retry' }); return; }
    wall = m.wall; up = m.up; lock = null; ease = null; looking = 0;
    T.begin(h.pyr, h.K, m.P, h.C, corners(h.pyr[0], [], 130, 24), up);
    hide = { caps: [{ P: m.P }], lastCap: clock, sharp: sharpness(h.pyr[0]), warn: '', size: m.size, n: 0, h: 0, want: 0, span: 0 };
    port.postMessage({ type: 'cap', first: true, img: { ...h.pyr[0], data: h.pyr[0].data.slice() }, P: m.P, C: h.C, wall, u: m.u, v: m.v, tr: T.pts.map((p) => ({ id: p.id, u: p.u, v: p.v, X: p.X })) });
    if (last && last.seq !== m.seq) { T.C = h.C; const D = h.C && last.C ? turnOf(h.C, last.C) : null; T.step(last.pyr, last.K, { D }); }
  } else if (m.type === 'seek') { if (hide) { hide = null; T.reset(); lock = null; ease = null; } ids = m.ids; sizes = m.sizes || {}; seenBox = null; for (const k of north.keys()) if (!ids.includes(k)) north.delete(k); wall = false; if (lock && !ids.includes(lock.id)) { lock = null; T.reset(); ease = null; } }
  else if (m.type === 'stop') { hide = null; lock = null; ids = []; ease = null; T.reset(); }
};
