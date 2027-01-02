// 추적 중인 한 사람의 부드러운 윤곽. 모델을 더 받지 않고, 상자 속 사람 모양 짐작과 옷·배경 색의 차이로 만듭니다.
// 몸에 빛을 입히거나 윤곽을 따라 효과를 그릴 때 씁니다. 정밀한 오려내기용은 아닙니다. DOM 없음.
export const SW = 40, SH = 72;
const WIDE = 0.66, TOP = -0.06, TALL = 1.12; // 키를 1 로 본 격자의 폭·위·높이
const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 서 있는 사람이 그 칸에 있을 확률
const PRIOR = (() => {
  const p = new Float32Array(SW * SH);
  for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++) {
    const x = Math.abs((i + 0.5) / SW - 0.5) * WIDE, y = TOP + TALL * (j + 0.5) / SH;
    // 가운데만 확실하고 가장자리로 갈수록 색에 맡깁니다. 옆으로 선 사람은 앞에서 본 사람의 절반 폭이라 넓게 단정하면 벽까지 몸이 됩니다.
    const r = Math.hypot(x / 0.05, (y - 0.075) / 0.076), head = 0.9 * (1 - step(0.35, 1.0, r)) + 0.3 * (1 - step(0.9, 1.4, r));
    const half = y < 0.2 ? 0.05 + 0.06 * step(0.13, 0.19, y) : y < 0.5 ? 0.115 : 0.095, sure = y < 0.5 ? 0.04 : 0.028;
    const trunk = step(0.12, 0.17, y) * (0.93 - 0.5 * step(sure, half, x)) * (1 - step(half, half + 0.05, x)) * (1 - 0.42 * step(0.56, 0.72, y)) * (1 - step(0.985, 1.02, y));
    const arms = 0.36 * step(0.17, 0.24, y) * (1 - step(0.5, 0.62, y)) * (1 - step(0.15, 0.24, x));
    const stride = 0.36 * step(0.5, 0.75, y) * (1 - step(0.985, 1.02, y)) * (1 - step(0.1 + 0.2 * (y - 0.5), 0.17 + 0.3 * (y - 0.5), x));
    p[j * SW + i] = Math.min(0.96, Math.max(0.012, head, trunk, arms, stride));
  }
  return p;
})();
// 머리는 몸통보다 앞이나 옆에 있을 수 있어 그 줄만 옆으로 밀어 봅니다.
const priorAt = (i, j, nod) => { const y = TOP + TALL * j / SH; if (y > 0.165) return PRIOR[j * SW + i]; const k = i - Math.round(nod / WIDE * SW); return k < 0 || k >= SW ? 0.015 : PRIOR[j * SW + k]; };
const zoneOf = (j) => { const y = TOP + TALL * j / SH; return y < 0.16 ? 0 : y < 0.5 ? 1 : 2; };
const smoothPass = (a, b) => {
  for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++) {
    const l = i ? i - 1 : 0, r = i < SW - 1 ? i + 1 : i, u = (j ? j - 1 : 0) * SW, d = (j < SH - 1 ? j + 1 : j) * SW, m = j * SW;
    b[m + i] = (a[u + l] + a[u + r] + a[d + l] + a[d + r] + 2 * (a[u + i] + a[d + i] + a[m + l] + a[m + r]) + 4 * a[m + i]) / 16;
  }
};

export function createSilhouette() {
  const fg = [0, 1, 2].map(() => new Float32Array(512)), bg = [0, 1, 2].map(() => new Float32Array(512));
  const bin = new Uint16Array(SW * SH), p = new Float32Array(SW * SH), q = new Float32Array(SW * SH), data = new Uint8Array(SW * SH);
  const stack = new Uint16Array(SW * SH), joined = new Uint8Array(SW * SH);
  // 몸통에서 이어진 곳만 남깁니다. 배경에 우연히 비슷한 색 조각이 따로 빛나지 않습니다.
  function join() {
    let n = 0;
    joined.fill(0);
    for (let i = 0; i < p.length; i++) if (PRIOR[i] > 0.9 && p[i] > 0.5) { joined[i] = 1; stack[n++] = i; }
    while (n) {
      const i = stack[--n], x = i % SW;
      for (const k of [i - SW, i + SW, x ? i - 1 : -1, x < SW - 1 ? i + 1 : -1]) if (k >= 0 && k < p.length && !joined[k]) { joined[k] = 1; if (p[k] > 0.46) stack[n++] = k; }
    }
  }
  let first = true, lean = 0, nod = 0;
  const scan = 27, col = new Float32Array(scan);
  // 지난 장면까지 배운 옷 색이 가로로 어디에 몰려 있는지(-0.13~0.13 키). 배경과 색이 비슷하면 0 에 가깝습니다.
  function axis(pic, cx, box, tall, z, y0, y1, reach) {
    const F = fg[z], B = bg[z];
    let fs = 1, bs = 1, base = 1e9, sum = 0, at = 0;
    for (let i = 0; i < 512; i++) { fs += F[i]; bs += B[i]; }
    if (fs < 20) return null;
    for (let i = 0; i < scan; i++) {
      const x = Math.round(cx + (i / (scan - 1) - 0.5) * 2 * (reach + 0.1) * tall);
      col[i] = 0;
      for (let j = 0; j < 9; j++) {
        const y = Math.round(box.y + (y0 + (y1 - y0) * j / 8) * tall);
        if (x < 0 || y < 0 || x >= pic.w || y >= pic.h) continue;
        const k = (y * pic.w + x) * 4, b = (pic.data[k] >> 5 << 6) | (pic.data[k + 1] >> 5 << 3) | (pic.data[k + 2] >> 5), f = F[b] / fs, g = B[b] / bs;
        col[i] += (f + 0.001) / (f + g + 0.002);
      }
      base = Math.min(base, col[i]);
    }
    let top = 0;
    for (let i = 0; i < scan; i++) top = Math.max(top, col[i]);
    if (top - base < 2.2) return null;
    // 가운데에서 이어진 덩이만 봅니다. 옆 사람 옷이 같아도 끌려가지 않습니다.
    let peak = -1, best = 0;
    for (let i = 0; i < scan; i++) { const v = (col[i] - base) * (1 - 0.6 * Math.abs(i / (scan - 1) - 0.5) * 2); if (v > best) { best = v; peak = i; } }
    const cut = base + (top - base) * 0.42;
    let a = peak, c = peak;
    while (a > 0 && col[a - 1] > cut) a--;
    while (c < scan - 1 && col[c + 1] > cut) c++;
    for (let i = a; i <= c; i++) { const v = col[i] - base; sum += v; at += v * i; }
    return Math.max(-reach, Math.min(reach, ((at / sum) / (scan - 1) - 0.5) * 2 * (reach + 0.1)));
  }
  // 돌려주는 값: 상자를 옆으로 옮길 만큼(같은 좌표)
  // pic: { data: RGBA, w, h }, box: 같은 좌표의 상자 { x, y, w, h, tall }, front: 앞을 가린 상자들, alone: 가까이에 다른 사람이 없음
  function update(pic, box, front = [], alone = !front.length) {
    const tall = box.tall || box.h, mid = box.x + box.w / 2;
    const found = !alone ? null : axis(pic, mid, box, tall, 1, 0.2, 0.46, 0.13);
    lean = found == null || Math.abs(found) < 0.012 ? 0 : Math.max(-0.03, Math.min(0.03, found * 0.45));
    const face = !alone ? null : axis(pic, mid + lean * tall, box, tall, 0, 0.03, 0.12, 0.07);
    nod += ((face == null ? 0 : face) - nod) * 0.4;
    const x0 = mid + lean * tall - tall * WIDE / 2, y0 = box.y + tall * TOP, cw = tall * WIDE / SW, ch = tall * TALL / SH;
    const wall = bg.map((h) => { let n = 1; for (let i = 0; i < 512; i++) n += h[i]; return n * 0.03; });
    for (let z = 0; z < 3; z++) for (let i = 0; i < 512; i++) { fg[z][i] *= 0.72; bg[z][i] *= 0.8; }
    for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++) {
      const n = j * SW + i, x = Math.round(x0 + (i + 0.5) * cw), y = Math.round(y0 + (j + 0.5) * ch);
      if (x < 0 || y < 0 || x >= pic.w || y >= pic.h) { bin[n] = 999; continue; }
      const k = (y * pic.w + x) * 4, b = (pic.data[k] >> 5 << 6) | (pic.data[k + 1] >> 5 << 3) | (pic.data[k + 2] >> 5);
      bin[n] = b;
      const z = zoneOf(j), pr = priorAt(i, j, nod);
      if (pr > (z === 2 ? 0.7 : 0.84)) fg[z][b] += bg[z][b] > wall[z] ? 0.2 : 1; /* 둘레에도 많은 색은 배경일 때가 많습니다 */ else if (pr < 0.05) bg[z][b] += 1;
    }
    const sum = (h) => { let s = 8; for (let i = 0; i < 512; i++) s += h[i]; return s; };
    const fs = fg.map(sum), bs = bg.map(sum);
    for (let j = 0; j < SH; j++) {
      const z = zoneOf(j), F = fg[z], B = bg[z];
      for (let i = 0; i < SW; i++) {
        const n = j * SW + i, b = bin[n], pr = priorAt(i, j, nod);
        if (b === 999) { p[n] = pr; continue; }
        // 옷과 배경에 같이 있는 색은 모양 짐작을 따릅니다.
        const f = (F[b] + 0.02) / fs[z] * pr, g = (B[b] + 0.02) / bs[z] * (1 - pr);
        p[n] = 0.9 * f / (f + g) + 0.1 * pr;
      }
    }
    smoothPass(p, q); smoothPass(q, p); join();
    // 옷과 배경 색이 거의 같으면 색으로는 못 가릅니다. 그때는 사람 모양 짐작으로 돌아갑니다.
    let got = 0, want = 0;
    for (let i = 0; i < p.length; i++) if (PRIOR[i] > 0.7) { want++; if (joined[i] && p[i] > 0.5) got++; }
    if (got < want * 0.3) { for (let i = 0; i < p.length; i++) p[i] = Math.max(p[i], PRIOR[i] > 0.5 ? 0.85 : 0); join(); }
    const bottom = box.y + box.h * 1.03; // 가구에 가린 아래쪽
    for (let j = 0; j < SH; j++) {
      const y = y0 + (j + 0.5) * ch, cut = y > bottom && box.h < tall * 0.88;
      for (let i = 0; i < SW; i++) {
        const n = j * SW + i, x = x0 + (i + 0.5) * cw;
        const v = cut || !joined[n] || front.some((o) => x > o.x + o.w * 0.12 && x < o.x + o.w * 0.88 && y > o.y && y < o.y + o.h) ? 0 : 255 * step(0.4, 0.74, p[n]);
        data[n] = first ? v : data[n] + (v - data[n]) * 0.75;
      }
    }
    first = false;
    return lean * tall;
  }
  return { update, data, w: SW, h: SH, rect: (box) => { const t = box.tall || box.h; return { x: box.x + box.w / 2 - t * WIDE / 2, y: box.y + t * TOP, w: t * WIDE, h: t * TALL }; } };
}
