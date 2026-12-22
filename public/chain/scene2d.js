// 산 넘어 산 배경(WebGL 이 없을 때 쓰는 2D 판): 새벽에서 밤으로 바뀌는 하늘, 겹겹 산줄기, 그리고 성공한 동작마다 솟는 새 봉우리.
// 봉우리 위에는 실제로 그린 궤적이 별자리로 남고 이름 깃발이 섭니다. 2D 캔버스만 씁니다.
import { strokes, COLORS } from './shapes.mjs';

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const lerp = (a, b, u) => a + (b - a) * u;
const ease = (u) => 1 - Math.pow(1 - u, 3);
const back = (u) => 1 + 2.4 * Math.pow(u - 1, 3) + 1.4 * Math.pow(u - 1, 2);
function seeded(seed) { let a = seed >>> 0 || 1; return () => { a = (a * 48271) % 2147483647; return a / 2147483647; }; }
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, u) => a.map((v, i) => Math.round(lerp(v, b[i], u)));
const rgb = (c, al = 1) => `rgba(${c[0]},${c[1]},${c[2]},${al})`;

// 하늘 위·가운데·아래, 먼 산, 가까운 산, 안개
const TIMES = [
  ['#1d2a5c', '#8a5a9e', '#ffb58a', '#6d5e96', '#243055', '#ffcfb0'], // 새벽
  ['#2f79c9', '#7fc0ea', '#ffe6c0', '#6f9fc0', '#1f4a55', '#fff0d8'], // 아침
  ['#1668c2', '#57a9e8', '#cfeeff', '#5d93b8', '#1c4a46', '#e8f8ff'], // 낮
  ['#2b2763', '#c4507a', '#ffb257', '#7a4a7e', '#2a2140', '#ffc08a'], // 노을
  ['#050a22', '#101c48', '#2b3f78', '#1d2c58', '#0a1028', '#6a80c8'] // 밤
].map((r) => r.map(hex));

export function createScene(canvas) {
  const g = canvas.getContext('2d');
  let W = 1600, H = 900, dpr = 1;
  let day = 0, dayTarget = 0, cam = 0;
  const peaks = [];
  const sparks = [];
  const stars = (() => { const r = seeded(11); return Array.from({ length: 150 }, () => [r(), r() * 0.62, r() * 1.6 + 0.4, r() * 6.3]); })();
  const clouds = (() => { const r = seeded(23); return Array.from({ length: 7 }, () => ({ x: r(), y: 0.08 + r() * 0.3, s: 0.6 + r(), v: 0.002 + r() * 0.004 })); })();
  const ridges = [0, 1, 2].map((k) => {
    const r = seeded(101 + k * 7);
    const n = 64, pts = Array.from({ length: n }, () => r());
    return { pts, k };
  });

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  resize();
  window.addEventListener('resize', resize);

  const spacing = () => Math.max(170, W * 0.15);
  const baseY = () => H * 0.93;
  const peakX = (i) => i * spacing();
  const peakH = (p) => H * (0.2 + 0.13 * p.hr);

  function addPeak({ motion, path, name, color, bare }) {
    const r = seeded(977 + peaks.length * 131);
    const prev = peaks.length ? peaks[peaks.length - 1].hr : 0.3;
    const p = { i: peaks.length, bare, motion, path: path && path.length > 3 ? path : null, name, color: color || '#fff', born: performance.now(), hr: clamp(prev + (r() - 0.42) * 0.7, 0.05, 1), seed: r() };
    const edge = (n) => Array.from({ length: n }, () => r() - 0.5);
    p.left = edge(5); p.right = edge(5);
    p.trees = Array.from({ length: 14 }, () => [r(), r(), r()]);
    peaks.push(p);
    for (let k = 0; k < 28; k++) sparks.push({ peak: p, a: r() * 6.28, v: 60 + r() * 180, t0: performance.now() + 350 });
  }
  let secret = false;
  const setSecret = (on) => { secret = on; };
  const reset = () => { peaks.length = 0; sparks.length = 0; cam = 0; day = dayTarget = 0; };
  const setDay = (u) => { dayTarget = clamp(u, 0, 1); };

  function colors() {
    const s = clamp(day, 0, 1) * (TIMES.length - 1), i = Math.min(TIMES.length - 2, Math.floor(s)), u = s - i;
    return TIMES[i].map((c, k) => mix(c, TIMES[i + 1][k], u));
  }
  function ridge(rd, yBase, amp, scroll, color) {
    const step = W / 9;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, H);
    const off = scroll / step;
    const i0 = Math.floor(off) - 1;
    const at = (i) => rd.pts[((i % rd.pts.length) + rd.pts.length) % rd.pts.length];
    for (let i = i0; i <= i0 + 12; i++) {
      const x = (i - off) * step, y = yBase - at(i) * amp;
      if (i === i0) g.lineTo(x, y);
      for (let k = 1; k <= 6; k++) {
        const u = k / 6, v = lerp(at(i), at(i + 1), u) + (at(i * 7 + k * 3) - 0.5) * (k === 6 ? 0 : 0.14);
        g.lineTo(x + step * u, yBase - v * amp);
      }
    }
    g.lineTo(W, H);
    g.closePath();
    g.fill();
  }
  function pine(x, y, s, color) {
    g.fillStyle = color;
    g.beginPath();
    for (let k = 0; k < 3; k++) {
      const yy = y - s * (0.35 + k * 0.33), w = s * (0.42 - k * 0.1);
      g.moveTo(x, yy - s * 0.42); g.lineTo(x + w, yy); g.lineTo(x - w, yy); g.closePath();
    }
    g.fill();
    g.fillRect(x - s * 0.05, y - s * 0.36, s * 0.1, s * 0.36);
  }
  function outline(p, x, top, base, half) {
    const L = [[x - half, base + 30]], R = [];
    for (let k = 1; k <= 5; k++) {
      const u = k / 6;
      L.push([x - half * (1 - u) + p.left[k - 1] * half * 0.14, lerp(base + 30, top, u) + p.left[4 - (k - 1)] * 18]);
      R.push([x + half * u + p.right[k - 1] * half * 0.14, lerp(top, base + 30, u) + p.right[4 - (k - 1)] * 18]);
    }
    return [...L, [x, top], ...R, [x + half, base + 30]];
  }
  const fillPoly = (pts, color) => { g.fillStyle = color; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };

  function mountain(p, c, now) {
    const x = peakX(p.i) - cam, half = spacing() * 1.05;
    if (x + half < 0 || x - half > W) return;
    const u = clamp((now - p.born) / 800, 0, 1);
    const base = baseY(), h = peakH(p) * back(u), top = base - h;
    const near = c[4];
    const tint = hex(COLORS[p.motion] || '#ffffff');
    const pts = outline(p, x, top, base, half);
    const grad = g.createLinearGradient(0, top, 0, base);
    grad.addColorStop(0, rgb(mix(mix(near, c[3], 0.55), tint, 0.22)));
    grad.addColorStop(1, rgb(mix(near, [0, 0, 0], 0.18)));
    fillPoly(pts, grad);
    // 그늘진 오른쪽 면
    const iTop = 6;
    fillPoly([[x, top], ...pts.slice(iTop + 1), [x + half * 0.12, base + 30], [x - half * 0.06, lerp(top, base, 0.5)]], 'rgba(6,8,24,.28)');
    // 눈 모자
    const capL = pts.slice(3, iTop), capR = pts.slice(iTop + 1, iTop + 4);
    const a = capL[1], b = capR[1];
    fillPoly([capL[1], capL[2], [x, top], capR[0], capR[1], [lerp(x, b[0], 0.55), b[1] - 6], [x + 4, lerp(top, b[1], 0.7)], [lerp(x, a[0], 0.45), a[1] + 8]], rgb(mix([255, 255, 255], c[5], 0.35), 0.93));
    // 산허리의 소나무
    for (const [tx, ty, ts] of p.trees) {
      const px = x + (tx - 0.5) * half * 1.5;
      const depth = 1 - Math.abs(px - x) / half;
      const py = base + 26 - ty * h * 0.34 * depth;
      pine(px, py, (14 + ts * 20) * (H / 900), rgb(mix(near, [0, 0, 0], 0.32 + ts * 0.12)));
    }
    return { x, top, u };
  }
  const topOf = (p, now) => ({ x: peakX(p.i) - cam, y: baseY() - peakH(p) * back(clamp((now - p.born) / 800, 0, 1)) });

  function trail(now) {
    // 봉우리를 넘어가는 빛나는 길
    g.lineCap = 'round';
    for (let i = 0; i < peaks.length; i++) {
      const p = peaks[i], b = topOf(p, now);
      if (b.x < -spacing() * 2 || b.x > W + spacing() * 2) continue;
      const a = i ? topOf(peaks[i - 1], now) : { x: b.x - spacing(), y: baseY() - H * 0.06 };
      const u = ease(clamp((now - p.born - 250) / 700, 0, 1));
      if (u <= 0) continue;
      const mx = (a.x + b.x) / 2, my = Math.max(a.y, b.y) + H * 0.07;
      const q = (t) => [(1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * mx + t * t * b.x, (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * my + t * t * b.y];
      const n = Math.max(2, Math.round(24 * u));
      g.beginPath();
      for (let k = 0; k <= n; k++) { const [x, y] = q((u * k) / n); if (k) g.lineTo(x, y); else g.moveTo(x, y); }
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = p.color; g.globalAlpha = 0.22; g.lineWidth = 14; g.stroke();
      g.globalAlpha = 0.9; g.lineWidth = 3.5; g.setLineDash([2, 10]); g.stroke(); g.setLineDash([]);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      if (u < 1) { const [hx, hy] = q(u); glowDot(hx, hy, 9, p.color); }
    }
  }
  function glowDot(x, y, r, color) {
    g.save();
    g.shadowColor = color; g.shadowBlur = r * 2.4;
    g.fillStyle = '#fff';
    g.beginPath(); g.arc(x, y, r * 0.55, 0, 7); g.fill();
    g.restore();
  }
  // 봉우리 위의 별자리와 깃발
  function marker(p, now) {
    if (p.bare) return;
    const t = topOf(p, now);
    if (t.x < -spacing() || t.x > W + spacing()) return;
    const age = now - p.born;
    const s = H * 0.05;
    const flagH = H * 0.045;
    if (age > 500) {
      const grow = ease(clamp((age - 500) / 400, 0, 1));
      g.strokeStyle = '#f4ead2'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(t.x, t.y + 2); g.lineTo(t.x, t.y - flagH * grow); g.stroke();
      const name = p.name || '';
      g.font = `900 ${Math.round(H * 0.019)}px "Pretendard Variable", sans-serif`;
      const label = name.length > 8 ? name.slice(0, 7) + '…' : name;
      const w = g.measureText(label).width + 18, fh = H * 0.028;
      const wave = Math.sin(now / 260 + p.i) * 3;
      const fy = t.y - flagH * grow;
      g.fillStyle = p.color;
      g.beginPath();
      g.moveTo(t.x, fy); g.lineTo(t.x + w * grow, fy + wave); g.lineTo(t.x + (w - 9) * grow, fy + fh / 2 + wave); g.lineTo(t.x + w * grow, fy + fh + wave); g.lineTo(t.x, fy + fh); g.closePath(); g.fill();
      g.fillStyle = '#111522'; g.textBaseline = 'middle'; g.textAlign = 'left';
      if (grow > 0.9) g.fillText(label, t.x + 6, fy + fh / 2 + wave / 2 + 1);
    }
    // 별자리: 실제 궤적이 있으면 그 모양, 없으면 본보기
    const cy = t.y - flagH - s * 1.25 - (p.i % 2) * s * 0.55;
    let lines;
    if (p.path) {
      const m = Math.max(1e-6, ...p.path.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y))));
      lines = [p.path.map(([x, y]) => [x / m, y / m])];
    } else lines = strokes(p.motion);
    const u = clamp((age - 300) / 900, 0, 1);
    const color = COLORS[p.motion] || '#fff';
    const seen = secret ? 1 - clamp((age - 1800) / 700, 0, 1) : 1;
    if (seen <= 0) return;
    g.save();
    g.globalAlpha = seen;
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const line of lines) {
      const n = Math.max(1, Math.floor((line.length - 1) * u));
      g.beginPath();
      for (let k = 0; k <= n; k++) { const x = t.x + line[k][0] * s, y = cy + line[k][1] * s; if (k) g.lineTo(x, y); else g.moveTo(x, y); }
      g.strokeStyle = rgb([6, 10, 30], 0.35); g.lineWidth = 8; g.stroke();
      g.strokeStyle = color; g.shadowColor = color; g.shadowBlur = 14; g.lineWidth = 3.2; g.stroke();
      g.shadowBlur = 0;
      const every = Math.max(1, Math.round(line.length / 7));
      for (let k = 0; k <= n; k += every) {
        const tw = 1 + 0.35 * Math.sin(now / 300 + k + p.i);
        g.fillStyle = '#fff'; g.beginPath(); g.arc(t.x + line[k][0] * s, cy + line[k][1] * s, 2.6 * tw, 0, 7); g.fill();
      }
    }
    g.restore();
  }

  function draw(dt) {
    const now = performance.now();
    day += (dayTarget - day) * Math.min(1, dt * 0.8);
    const camTarget = peaks.length ? peakX(peaks.length - 1) - W * 0.66 : -W * 0.66;
    cam += (camTarget - cam) * Math.min(1, dt * 2.2);
    const c = colors();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sky = g.createLinearGradient(0, 0, 0, H * 0.82);
    sky.addColorStop(0, rgb(c[0])); sky.addColorStop(0.55, rgb(c[1])); sky.addColorStop(1, rgb(c[2]));
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    const night = clamp((day - 0.7) / 0.25, 0, 1), dawn = clamp(1 - day / 0.2, 0, 1);
    const starA = Math.max(night, dawn * 0.45);
    if (starA > 0.01) {
      g.fillStyle = '#fff';
      for (const [x, y, r, ph] of stars) { g.globalAlpha = starA * (0.55 + 0.45 * Math.sin(now / 600 + ph)); g.fillRect(x * W, y * H, r, r); }
      g.globalAlpha = 1;
    }
    // 해와 달
    const sunU = clamp(day / 0.8, 0, 1);
    const sx = W * (0.1 + 0.8 * sunU), sy = H * (0.62 - 0.42 * Math.sin(Math.PI * (0.08 + 0.86 * sunU)));
    if (day < 0.82) {
      const sg = g.createRadialGradient(sx, sy, 0, sx, sy, H * 0.2);
      sg.addColorStop(0, rgb(c[5], 0.95)); sg.addColorStop(0.2, rgb(c[5], 0.5)); sg.addColorStop(1, rgb(c[5], 0));
      g.fillStyle = sg; g.fillRect(sx - H * 0.2, sy - H * 0.2, H * 0.4, H * 0.4);
      g.fillStyle = '#fff6dc'; g.beginPath(); g.arc(sx, sy, H * 0.038, 0, 7); g.fill();
    }
    if (night > 0.01) {
      const mx = W * 0.2, my = H * 0.2;
      g.globalAlpha = night;
      g.fillStyle = '#f4f1dc'; g.beginPath(); g.arc(mx, my, H * 0.04, 0, 7); g.fill();
      g.fillStyle = rgb(c[0]); g.beginPath(); g.arc(mx + H * 0.018, my - H * 0.01, H * 0.034, 0, 7); g.fill();
      g.globalAlpha = 1;
    }
    for (const cl of clouds) {
      const x = ((cl.x + now / 1000 * cl.v - cam * 0.00004) % 1.3 + 1.3) % 1.3 * W - W * 0.15, y = cl.y * H, s = cl.s * H * 0.05;
      g.fillStyle = rgb(mix(c[5], [255, 255, 255], 0.3), 0.16);
      for (const [dx, dy, r] of [[0, 0, 1], [1.1, -0.35, 1.2], [2.3, 0.05, 0.9], [-1, 0.2, 0.75]]) { g.beginPath(); g.ellipse(x + dx * s, y + dy * s, r * s * 1.3, r * s * 0.55, 0, 0, 7); g.fill(); }
    }
    const haze = (y, a) => { const m = g.createLinearGradient(0, y - H * 0.1, 0, y + H * 0.06); m.addColorStop(0, rgb(c[5], 0)); m.addColorStop(1, rgb(c[5], a)); g.fillStyle = m; g.fillRect(0, y - H * 0.1, W, H * 0.16); };
    ridge(ridges[0], H * 0.74, H * 0.24, cam * 0.12 + 400, rgb(mix(c[3], c[2], 0.45)));
    haze(H * 0.73, 0.35);
    ridge(ridges[1], H * 0.82, H * 0.21, cam * 0.25 + 900, rgb(mix(c[3], c[2], 0.12)));
    haze(H * 0.81, 0.32);
    ridge(ridges[2], H * 0.9, H * 0.17, cam * 0.45, rgb(mix(c[3], c[4], 0.55)));
    haze(H * 0.89, 0.22);
    for (const p of peaks) mountain(p, c, now);
    // 앞쪽 숲
    g.fillStyle = rgb(mix(c[4], [0, 0, 0], 0.45));
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W + 20; x += 20) g.lineTo(x, H * 0.965 + Math.sin((x + cam * 0.8) / 130) * H * 0.01);
    g.lineTo(W, H); g.fill();
    const step = 46, off = cam * 0.8;
    for (let i = Math.floor(off / step) - 1; i * step - off < W + step; i++) {
      const k = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      pine(i * step - off + k * 20, H * 0.975 + Math.sin((i * step) / 130) * H * 0.01, H * (0.025 + 0.04 * k), rgb(mix(c[4], [0, 0, 0], 0.4 + k * 0.15)));
    }
    trail(now);
    for (const p of peaks) marker(p, now);
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i], age = (now - s.t0) / 1000;
      if (age > 1.1) { sparks.splice(i, 1); continue; }
      if (age < 0) continue;
      const t = topOf(s.peak, now);
      g.globalAlpha = 1 - age / 1.1;
      g.fillStyle = s.peak.color;
      g.fillRect(t.x + Math.cos(s.a) * s.v * age, t.y + Math.sin(s.a) * s.v * age + 120 * age * age, 4, 4);
      g.globalAlpha = 1;
    }
  }
  return { draw, addPeak, reset, setDay, setSecret, setTour() {}, setClear() {}, resize, get count() { return peaks.length; } };
}
