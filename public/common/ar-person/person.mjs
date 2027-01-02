// 카메라 속 사람이 누구인지 알아보는 순수 계산: 옷 색 특징값, 비교, 조준 판정. 게임 규칙은 없습니다.
// DOM 이 없어 폰·큰 화면·node 시험이 같이 씁니다. 사진은 어디에도 저장하거나 보내지 않습니다.

// ---------- 옷 색 특징값 ----------
const HUES = 12;
export const BINS = HUES * 2 + 4; // 색상 12 × 밝기 2 + 무채색 밝기 4
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function rgbToHsv(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [h * 60, max ? d / max : 0, max / 255];
}

// 장면마다 다른 노출과 조명 색을 덜어 내는 배율(R, G, B). rgba: 장면 전체를 성기게 뽑은 점들.
// 밝은 점일수록 조명 색을 잘 보여 주므로 5제곱 평균을 씁니다. 절반쯤만 되돌려 단색 벽 앞에서도 옷 색이 뒤집히지 않습니다.
export function lightGain(rgba, step = 4) {
  const m = [0, 0, 0];
  let l = 0, n = 0;
  for (let i = 0; i < rgba.length; i += step, n++) {
    l += rgba[i] * 0.3 + rgba[i + 1] * 0.59 + rgba[i + 2] * 0.11;
    for (let k = 0; k < 3; k++) m[k] += (rgba[i + k] / 255) ** 5;
  }
  if (!n) return [1, 1, 1];
  const top = m.map((v) => Math.max(0.02, (v / n) ** 0.2)), mid = (top[0] + top[1] + top[2]) / 3;
  const gain = Math.min(3, Math.max(0.75, 105 / (l / n + 4))) ** 0.75;
  return top.map((v) => gain * Math.min(1.35, Math.max(0.74, mid / v)) ** 0.5);
}
// 하얗게 날아간 점의 비율(0~1). 창문이나 조명을 등진 역광이면 커집니다.
export function blownOut(rgba, step = 4) {
  let c = 0, n = 0;
  for (let i = 0; i < rgba.length; i += step, n++) if (rgba[i] > 246 && rgba[i + 1] > 246 && rgba[i + 2] > 246) c++;
  return n ? c / n : 0;
}
// 역광에서는 배경에 맞춘 노출 탓에 사람만 어둡게 찍힙니다. 얼마나 어두운지는 장면만 봐서는 알 수 없어
// 옷 밝기를 세 가지로 되돌려 보고 명단과 가장 닮은 것을 씁니다. 아무와도 안 닮으면 가운데 값입니다.
export const BACKLIT = 0.12;
const LIFT = [1, 1.35, 1.75];
export function bestLift(make, known) {
  const views = LIFT.map(make);
  let best = views[1], top = 0.6;
  for (const d of views) for (const k of known) { const s = similarity(d, k); if (s > top) { top = s; best = d; } }
  return best;
}
export function applyGain(pixels, gain) {
  for (let i = 0; i < pixels.length; i += 4) for (let k = 0; k < 3; k++) pixels[i + k] = pixels[i + k] * gain[k];
  return pixels;
}

// pixels: RGBA 바이트 배열. 합이 1 인 히스토그램을 돌려줍니다. 경계에서 값이 튀지 않게 이웃 칸에 나눠 담습니다.
export function histogram(pixels, hist = new Float64Array(BINS)) {
  for (let i = 0; i < pixels.length; i += 4) {
    const [h, s, v] = rgbToHsv(pixels[i], pixels[i + 1], pixels[i + 2]);
    const chroma = smooth(0.16, 0.36, s) * smooth(0.07, 0.2, v);
    if (chroma > 0) {
      const hp = h / (360 / HUES), h0 = Math.floor(hp) % HUES, hf = hp - Math.floor(hp), h1 = (h0 + 1) % HUES;
      const vf = smooth(0.3, 0.75, v);
      hist[h0 * 2] += chroma * (1 - hf) * (1 - vf);
      hist[h0 * 2 + 1] += chroma * (1 - hf) * vf;
      hist[h1 * 2] += chroma * hf * (1 - vf);
      hist[h1 * 2 + 1] += chroma * hf * vf;
    }
    if (chroma < 1) {
      const gp = Math.max(0, Math.min(3, (v - 0.12) / 0.25)), g0 = Math.floor(gp), gf = gp - g0;
      hist[HUES * 2 + g0] += (1 - chroma) * (1 - gf);
      if (g0 < 3) hist[HUES * 2 + g0 + 1] += (1 - chroma) * gf;
    }
  }
  return hist;
}
const normalise = (h) => { let s = 0; for (const x of h) s += x; return s ? Array.from(h, (x) => x / s) : Array.from(h); };
const toBytes = (h) => (h ? normalise(h).map((x) => Math.round(x * 255)) : null);

// 평균 색(화면 표시용 색 조각). 사진이 아니라 색 하나입니다.
export function meanColor(pixels) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < pixels.length; i += 4) { r += pixels[i]; g += pixels[i + 1]; b += pixels[i + 2]; n++; }
  const hex = (x) => Math.round(x / (n || 1)).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

// upper·lower: RGBA 배열(또는 배열 여러 개). lower 는 안 보이면 null.
export function makeDescriptor(upper, lower) {
  const build = (parts) => {
    if (!parts) return null;
    const list = Array.isArray(parts) ? parts : [parts];
    const h = new Float64Array(BINS);
    for (const p of list) histogram(p, h);
    return toBytes(h);
  };
  return { u: build(upper), l: build(lower) };
}
export function averageDescriptors(list) {
  const avg = (key) => {
    const have = list.filter((d) => d && d[key]);
    if (!have.length) return null;
    return toBytes(have[0][key].map((_, i) => have.reduce((a, d) => a + d[key][i], 0)));
  };
  return { u: avg('u'), l: avg('l') };
}
export function validDescriptor(d) {
  const ok = (a) => Array.isArray(a) && a.length === BINS && a.every((x) => Number.isFinite(x) && x >= 0 && x <= 255) && a.some((x) => x > 0);
  return Boolean(d && ok(d.u) && (d.l === null || d.l === undefined || ok(d.l)));
}
function bhatta(a, b) {
  let sa = 0, sb = 0, s = 0;
  for (let i = 0; i < a.length; i++) { sa += a[i]; sb += b[i]; s += Math.sqrt(a[i] * b[i]); }
  return sa && sb ? s / Math.sqrt(sa * sb) : 0;
}
// 0(전혀 다름) ~ 1(같음). 하의가 안 보이면 상의만 보되 조금 깎습니다.
export function similarity(a, b) {
  if (!a || !b || !a.u || !b.u) return 0;
  const u = bhatta(a.u, b.u);
  if (!a.l || !b.l) return u * 0.95;
  return u * 0.65 + bhatta(a.l, b.l) * 0.35;
}

export const MATCH_MIN = 0.62; // 이보다 낮으면 모르는 사람
export const MARGIN = 0.1; // 1등과 2등 차이가 이 이상이면 확실
export const LOOKALIKE = 0.8; // 로비에서 "옷이 비슷해요" 경고

// candidates: [{ slot, d }] (쏜 사람을 뺀 등록한 모두). anyPerson: 두 명이 하는 판.
export function identify(obs, candidates, { anyPerson = false } = {}) {
  if (anyPerson && candidates.length === 1) return { slot: candidates[0].slot, conf: 1, why: null, score: 1 };
  if (!candidates.length) return { slot: null, conf: 0, why: 'stranger', score: 0 };
  if (!obs) return { slot: null, conf: 0, why: 'unsure', score: 0 };
  const ranked = candidates.map((c) => ({ slot: c.slot, score: similarity(obs, c.d) })).sort((a, b) => b.score - a.score);
  const best = ranked[0], second = ranked[1];
  if (best.score < MATCH_MIN) return { slot: null, conf: 0, why: 'stranger', score: best.score };
  const gap = second ? best.score - second.score : 1;
  if (gap < MARGIN * 0.5) return { slot: null, conf: 0, why: 'unsure', score: best.score };
  // 차이가 작으면 피해를 절반만 줍니다(엉뚱한 사람에게 크게 들어가지 않게).
  return { slot: best.slot, conf: gap >= MARGIN ? 1 : 0.5, why: null, score: best.score, gap };
}

export function lookalikes(players) {
  const out = [];
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      if (!players[i].d || !players[j].d) continue;
      const s = similarity(players[i].d, players[j].d);
      if (s >= LOOKALIKE) out.push({ a: players[i].slot, b: players[j].slot, score: s });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

// 아무도 안 입은 색을 골라 권합니다.
const SUGGEST = [['빨간', 0], ['주황', 30], ['노란', 55], ['초록', 120], ['하늘색', 195], ['파란', 230], ['보라', 280], ['분홍', 325]];
export function suggestColor(players) {
  let best = null;
  for (const [name, hue] of SUGGEST) {
    const bin = Math.round(hue / 30) % HUES;
    let used = 0;
    for (const p of players) if (p.d && p.d.u) used = Math.max(used, p.d.u[bin * 2] + p.d.u[bin * 2 + 1]);
    if (!best || used < best.used) best = { name, used, color: `hsl(${hue} 90% 55%)` };
  }
  return best;
}

// 확실하게 맞았을 때만 조명 변화를 조금씩 따라갑니다. 처음 등록한 값에서 너무 멀어지면 멈춥니다.
export function adapt(current, obs, original, rate = 0.08) {
  if (!current || !obs) return current;
  const mix = (a, b) => (a && b ? toBytes(a.map((x, i) => x * (1 - rate) + b[i] * rate)) : a);
  const next = { u: mix(current.u, obs.u), l: mix(current.l, obs.l) };
  return similarity(next, original) >= 0.88 ? next : current;
}

// ---------- 사람 상자 ----------
// box: { x, y, w, h, tall? } (화면 픽셀). 가까워서 아래가 잘리면 전체 키를 어깨 폭으로 어림합니다.
// tall: 추적하며 기억한 전체 키. 소파·담장에 다리가 가려 상자가 짧아져도 몸통 자리와 거리가 틀어지지 않습니다.
export function regions(box, fw, fh) {
  const cut = box.y + box.h >= fh * 0.975;
  const full = Math.max(cut ? Math.max(box.h, box.w * 2.7) : box.h, box.tall || 0);
  const end = cut ? fh : box.y + box.h * 1.02;
  const rect = (x0, x1, y0, y1) => ({ x: box.x + box.w * x0, y: box.y + full * y0, w: box.w * (x1 - x0), h: full * (y1 - y0) });
  const clip = (r) => {
    const x = Math.max(0, r.x), y = Math.max(0, r.y);
    return { x, y, w: Math.max(0, Math.min(fw, r.x + r.w) - x), h: Math.max(0, Math.min(fh, r.y + r.h) - y) };
  };
  const lowerA = clip(rect(0.27, 0.45, 0.57, 0.74)), lowerB = clip(rect(0.55, 0.73, 0.57, 0.74));
  return {
    full,
    head: rect(0.3, 0.7, 0, 0.17),
    torso: rect(0.18, 0.82, 0.16, 0.52),
    upper: clip(rect(0.32, 0.68, 0.22, 0.43)),
    // 하의가 반도 안 보이면 상의만 씁니다.
    lower: lowerA.h >= full * 0.08 && lowerA.y + full * 0.1 <= end ? [lowerA, lowerB] : null
  };
}
const inside = (r, x, y, p = 0) => x >= r.x - p && x <= r.x + r.w + p && y >= r.y - p && y <= r.y + r.h + p;

// 조준점이 어느 사람의 어디에 있는지. 몸통(머리 포함)이 팔다리보다 먼저, 그다음 몸 가운데에 가까운 쪽, 그래도 겹치면 앞에 선(큰) 사람.
export function pickTarget(boxes, cx, cy, fw, fh, pad = 0) {
  let best = null;
  boxes.forEach((box, i) => {
    const rg = regions(box, fw, fh);
    const p = box.w * pad;
    if (!inside(box, cx, cy, p)) return;
    const zone = inside(rg.torso, cx, cy, p) || inside(rg.head, cx, cy, p) ? 'torso' : 'limb';
    const core = Math.abs(cx - box.x - box.w / 2) < box.w * 0.34;
    const rank = (zone === 'torso' ? 1e9 : 0) + (core ? 5e8 : 0) + box.w * rg.full;
    if (!best || rank > best.rank) best = { index: i, zone, rank, full: rg.full };
  });
  return best;
}
// 세로 화면 뒤 카메라(세로 화각 약 65도)에서 키 1.7m 사람이 차지하는 비율로 거리를 어림합니다.
export const distanceFor = (size) => Math.max(0.5, Math.min(40, 1.33 / Math.max(0.01, size)));

// 쏜 사람을 뺀 명단에서 관측한 특징값의 주인을 찾습니다. 명단 전체(등록 안 한 사람 포함)를 넘기면
// 두 명이 하는 판(anyPerson 생략 시 명단이 2명)에서는 등록 없이도 상대로 봅니다.
export function identifyIn(obs, roster, self, { anyPerson = roster.length === 2 } = {}) {
  const others = roster.filter((p) => p.slot !== self);
  return identify(obs, others.filter((p) => anyPerson || p.d), { anyPerson });
}

// 화면 가운데(조준점)에 있는 사람. tracks: [{ box, d }] 는 w×h 좌표. 사람이 없으면 null.
export function aimAt(tracks, w, h, { pad = 0, roster = [], self = null, anyPerson } = {}) {
  const hit = pickTarget(tracks.map((t) => t.box), w / 2, h / 2, w, h, pad);
  if (!hit) return null;
  const track = tracks[hit.index];
  const r = identifyIn(track.d, roster, self, { anyPerson: anyPerson ?? roster.length === 2 });
  return { slot: r.slot, confidence: r.conf, why: r.why, box: track.box, zone: hit.zone, size: hit.full / h, descriptor: track.d || null, track };
}
