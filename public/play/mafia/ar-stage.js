// AR 마피아 심판 장면: 누구에게 조명·표시·끈·유령을 붙일지 받아 카메라 그림과 겹쳐 그립니다.
// 판의 규칙과 역할은 모릅니다. 밤에는 사람 정보를 아예 쓰지 않습니다.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const TINT = 192; // 몸 모양 가림판의 크기
const rnd = (i) => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5; return x - Math.floor(x); };

// 손가락으로 쓱 그은 X 표시
function brush() {
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  const g = c.getContext('2d');
  g.lineCap = 'round'; g.strokeStyle = '#fff';
  for (const [x0, y0, x1, y1, s] of [[24, 30, 134, 128, 1], [130, 24, 30, 136, 9]]) {
    for (let k = 0; k < 15; k++) { // 붓털
      const o = (k - 7) * 1.55, n = [-(y1 - y0), x1 - x0], len = Math.hypot(...n), ox = n[0] / len * o, oy = n[1] / len * o, a = rnd(k + s) * 0.09, b = 1 - rnd(k * 3 + s) * 0.16;
      g.globalAlpha = 0.35 + rnd(k * 7 + s) * 0.6; g.lineWidth = 2.2 + rnd(k * 5 + s) * 1.6;
      g.beginPath(); g.moveTo(x0 + (x1 - x0) * a + ox, y0 + (y1 - y0) * a + oy);
      g.quadraticCurveTo((x0 + x1) / 2 + ox + 5, (y0 + y1) / 2 + oy - 6, x0 + (x1 - x0) * b + ox, y0 + (y1 - y0) * b + oy); g.stroke();
    }
  }
  g.globalAlpha = 0.9; // 흘러내린 자국
  for (const [x, y, l] of [[60, 74, 30], [99, 98, 42], [118, 118, 26], [44, 124, 22]]) { g.lineWidth = 3.4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.6, y + l); g.stroke(); g.beginPath(); g.arc(x + 0.6, y + l, 2.6, 0, 7); g.fillStyle = '#fff'; g.fill(); }
  return c;
}

export function createStage({ view, masks }) {
  const matte = document.createElement('canvas'), mg = matte.getContext('2d');
  const tint = document.createElement('canvas'), tg = tint.getContext('2d');
  tint.width = tint.height = TINT;
  const s = { spot: 0, red: 0, rise: 0, ghost: 0, rope: 0, mark: 0 };
  let shift = null, speed = 0, wasNight = null;
  let beam = null, focusId = 0, lastAt = 0, seen = false, xMark = null, markId = 0, drawnAt = 0, waitAt = 0;

  // 몸의 크기에서 가슴 자리를 어림합니다(앉아서 아래가 가린 사람도)
const chest = (r) => {
    const sit = clamp((r.w / r.h - 0.32) / 0.22, 0, 1), y = 0.31 + 0.24 * sit, rows = masks.get(r.tr).rows, row = rows && rows[Math.floor(y * rows.length)];
    const mid = row && row[1] - row[0] > 0.25 ? clamp((row[0] + row[1]) / 2, 0.35, 0.65) : 0.5;
    return { x: r.x + r.w * mid, y: r.y + r.h * y, full: Math.max(r.h, r.w * 2.2) };
  };
  // 가림판(색 하나로 물들여)을 사람 자리에. fade: 아래로 갈수록 사라짐
  function stamp(tr, r, color, k, fade) {
    const m = masks.get(tr);
    tg.globalCompositeOperation = 'source-over'; tg.clearRect(0, 0, TINT, TINT); tg.drawImage(m.c, 0, 0, TINT, TINT);
    tg.globalCompositeOperation = 'source-in';
    if (fade) { const g = tg.createLinearGradient(0, 0, 0, TINT); g.addColorStop(0, `rgba(${color},1)`); g.addColorStop(0.5, `rgba(${color},.95)`); g.addColorStop(0.92, `rgba(${color},0)`); tg.fillStyle = g; } else tg.fillStyle = `rgb(${color})`;
    tg.fillRect(0, 0, TINT, TINT);
    mg.drawImage(tint, (r.x + m.rel.x * r.w) * k, (r.y + m.rel.y * r.h) * k, m.rel.w * r.w * k, m.rel.h * r.h * k);
  }
  function stampMark(tr, r, k, amount) {
    if (!xMark) xMark = brush();
    const m = masks.get(tr), c = chest(r), size = Math.min(r.w * 0.62, c.full * 0.3) * (1.25 - 0.25 * ease(amount));
    const bx = r.x + m.rel.x * r.w, by = r.y + m.rel.y * r.h, bw = m.rel.w * r.w, bh = m.rel.h * r.h;
    tg.globalCompositeOperation = 'source-over'; tg.clearRect(0, 0, TINT, TINT); tg.drawImage(m.c, 0, 0, TINT, TINT);
    // 몸 모양 안에만 칠합니다
    tg.globalCompositeOperation = 'source-in'; tg.globalAlpha = ease(amount);
    tg.drawImage(xMark, (c.x - size / 2 - bx) / bw * TINT, (c.y - size / 2 - by) / bh * TINT, size / bw * TINT, size / bh * TINT);
    tg.globalAlpha = 1; tg.globalCompositeOperation = 'source-atop'; tg.fillStyle = '#00f'; tg.fillRect(0, 0, TINT, TINT); tg.globalCompositeOperation = 'source-over';
    mg.drawImage(tint, bx * k, by * k, bw * k, bh * k);
  }

  // 밧줄은 따로 그린 뒤 몸 모양으로 잘라 얹습니다. 끝이 몸 옆선을 따라 뒤로 돌아가 보입니다.
  const layer = document.createElement('canvas'), lg = layer.getContext('2d');
  function bind(og, tr, r, amount, drop, W, H) {
    const k = 1.5, a = Math.round(W * k), b = Math.round(H * k), m = masks.get(tr);
    if (layer.width !== a || layer.height !== b) { layer.width = a; layer.height = b; }
    lg.setTransform(1, 0, 0, 1, 0, 0); lg.globalCompositeOperation = 'source-over'; lg.clearRect(0, 0, a, b); lg.setTransform(k, 0, 0, k, 0, 0);
    rope(lg, tr, r, amount, drop);
    { lg.globalCompositeOperation = 'destination-in'; const g = r.w * 0.012; lg.drawImage(m.c, r.x + m.rel.x * r.w - g, r.y + m.rel.y * r.h - g, m.rel.w * r.w + g * 2, m.rel.h * r.h + g * 2); }
    lg.globalCompositeOperation = 'source-atop'; lg.fillStyle = s.red > 0.02 ? `rgba(150,8,6,${0.55 * s.red})` : `rgba(8,8,16,${0.45 * (1 - s.spot)})`; lg.fillRect(0, 0, W, H);
    og.drawImage(layer, 0, 0, W, H);
  }
  // 몸을 감은 밧줄. 몸의 좌우 끝을 알면 그 폭에 맞춰 뒤로 돌아가듯 끝을 감춥니다. drop: 0 감김 → 1 풀려 떨어짐
  function rope(og, tr, r, amount, drop) {
    const m = masks.get(tr), c = chest(r), th = clamp(r.w * 0.052, 5, 15);
    const edge = (y) => {
      const row = m.rows && m.rows[clamp(Math.floor((y - r.y) / r.h * m.rows.length), 0, m.rows.length - 1)];
      if (!row || row[1] - row[0] < 0.25) return [r.x + r.w * 0.04, r.x + r.w * 0.96];
      return [r.x + (row[0] - 0.05) * r.w, r.x + (row[1] + 0.05) * r.w];
    };
    og.save();
    og.globalAlpha = (1 - ease((drop - 0.55) / 0.45));
    for (let n = 0; n < 4; n++) {
      const on = ease(amount * 1.9 - n * 0.28);
      if (on <= 0) continue;
      const fall = drop * drop * r.h * (0.62 + n * 0.05), y0 = c.y + (n - 1.2) * th * (1.55 - drop * 0.5) + fall, [l, rt] = edge(y0), w = rt - l;
      const spread = 1, x0 = l + w / 2 - w / 2 * spread, x1 = l + w / 2 + w / 2 * spread, tilt = (rnd(n + 3) - 0.5) * th * 1.8, sag = w * (0.075 + rnd(n) * 0.03) + drop * w * 0.12;
      const P = (t) => [x0 + (x1 - x0) * t, y0 + tilt * (t - 0.5) + Math.sin(t * Math.PI) * sag + Math.sin(t * 21 + n) * th * 0.05];
      const path = (from, to) => { og.beginPath(); for (let i = 0; i <= 28; i++) { const [x, y] = P(from + (to - from) * i / 28); if (i) og.lineTo(x, y); else og.moveTo(x, y); } };
      og.lineCap = 'butt';
      path(0, on); og.strokeStyle = 'rgba(0,0,0,.42)'; og.lineWidth = th * 1.25; og.save(); og.translate(0, th * 0.42); og.stroke(); og.restore();
      path(0, on); og.strokeStyle = '#4a3420'; og.lineWidth = th; og.stroke();
      path(0, on); og.strokeStyle = '#9c7a4c'; og.lineWidth = th * 0.82; og.stroke();
      // 꼬인 결
      const count = Math.max(8, Math.round(w / th * 1.7));
      og.lineCap = 'round';
      for (let i = 0; i < count * on; i++) {
        const t = (i + 0.5) / count, [x, y] = P(t), [xa, ya] = P(Math.min(1, t + 0.02)), a = Math.atan2(ya - y, xa - x);
        const side = Math.sin(t * Math.PI), h = th * 0.36;
        og.save(); og.translate(x, y); og.rotate(a);
        og.strokeStyle = 'rgba(52,34,17,.85)'; og.lineWidth = th * 0.13; og.beginPath(); og.moveTo(-h * 0.9, h); og.quadraticCurveTo(-h * 0.1, 0, h * 0.9, -h); og.stroke();
        og.strokeStyle = `rgba(238,208,156,${0.25 + 0.5 * side})`; og.lineWidth = th * 0.16; og.beginPath(); og.moveTo(-h * 0.2, h * 0.35); og.quadraticCurveTo(h * 0.35, -h * 0.2, h * 1.15, -h * 0.85); og.stroke();
        og.restore();
      }
      // 몸 옆으로 돌아가는 곳은 어둡게
      const g = og.createLinearGradient(x0, 0, x1, 0);
      g.addColorStop(0, 'rgba(10,6,3,.85)'); g.addColorStop(0.13, 'rgba(10,6,3,0)'); g.addColorStop(0.87, 'rgba(10,6,3,0)'); g.addColorStop(1, 'rgba(10,6,3,.85)');
      path(0, on); og.lineCap = 'butt'; og.strokeStyle = g; og.lineWidth = th * 0.96; og.stroke();
    }
    og.restore();
  }

  // WebGL 이 안 되는 폰: 카메라 그림 위에 어둠과 빛만 얹습니다
  function plain(og, W, H, r, ghosts, screen) {
    if (s.spot > 0.01) {
      og.save(); og.fillStyle = `rgba(4,6,14,${0.74 * s.spot})`; og.fillRect(0, 0, W, H);
      if (r) { const m = masks.get(r.tr); og.globalCompositeOperation = 'destination-out'; og.globalAlpha = s.spot; og.drawImage(m.c, r.x + m.rel.x * r.w, r.y + m.rel.y * r.h, m.rel.w * r.w, m.rel.h * r.h); }
      og.restore();
    }
    for (const t of ghosts) { const b = screen(t); mg.globalCompositeOperation = 'source-over'; mg.clearRect(0, 0, matte.width, matte.height); stamp(t, b, '170,215,255', 0.5, true); og.save(); og.globalAlpha = 0.5; og.drawImage(matte, 0, -b.h * 0.1, W, H); og.restore(); }
  }

  return {
    get focusId() { return focusId; },
    get seen() { return seen; },
    get levels() { return { ...s }; },
    // f: { ap, src(지금 장면 canvas), W, H, now, night, focus, ghosts, mark, beat, soft, at }
    draw(og, f) {
      const dt = clamp((f.now - lastAt) / 1000, 0, 0.1); lastAt = f.now;
      const { ap, W, H, night, src } = f, w = ap.seq < 0 ? 0 : src.width, h = src.height;
      const to = (k, v, rate) => { s[k] += (v - s[k]) * (1 - Math.exp(-dt * rate)); if (Math.abs(s[k] - v) < 0.002) s[k] = v; };
      const screen = (tr) => { const r = ap.toScreen(tr.box, W, H); r.tr = tr; return r; };
      const age = (f.now - (f.at || 0)) / 1000;
      if (wasNight !== night) { wasNight = night; if (view) view.reset(); } // 낮밤이 바뀌면 밝기를 바로 새로 맞춥니다
      let r = null;
      if (night) { s.spot = s.red = s.ghost = s.rise = s.rope = s.mark = 0; beam = null; focusId = 0; } else {
        const { focus, beat } = f;
        seen = Boolean(focus);
        if (focus) {
          r = screen(focus);
          const m = masks.get(focus), top = m.rows && (m.rows[1] || m.rows[2] || m.rows[3]);
          const want = { x: top ? r.x + r.w * (top[0] + top[1]) / 2 : r.x + r.w / 2, y: r.y, w: r.w * 0.6, b: r.y + r.h };
          const jump = !beam || focus.id !== focusId;
          if (!beam || s.spot < 0.15) beam = want;
          else { const q = 1 - Math.exp(-dt * (jump ? 7 : 20)); for (const k in want) beam[k] += (want[k] - beam[k]) * q; }
          focusId = focus.id;
        }
        // 폰을 홱 돌리는 동안에는 조명을 낮춰 두고, 손이 멈추면 다시 떨어뜨립니다
        const at = ap.shift || { x: 0, y: 0 };
        if (shift && dt > 0) speed += (Math.min(6, Math.hypot(at.x - shift.x, at.y - shift.y) / (ap.frame.w || 1) / dt) - speed) * (1 - Math.exp(-dt * 9));
        shift = { x: at.x, y: at.y };
        const still = 1 - clamp((speed - 0.7) / 1.2, 0, 0.8);
        const out = beat === 'out';
        let light = !focus ? 0 : out ? (age < 1.5 ? 1 : 0.62) : beat === 'free' ? 0.72 : f.soft ?? 1;
        // 새로 겨눈 사람은 몸 모양이 나온 뒤에 비춥니다(둥근 얼룩이 먼저 뜨지 않게). 0.6초를 넘기면 그냥 비춥니다.
        if (!focus || masks.get(focus).sharp || !masks.ready) waitAt = 0; else if (!waitAt) waitAt = f.now;
        const bare = Boolean(waitAt && f.now - waitAt < 600);
        if (bare) light = 0;
        to('spot', light * still, light * still > s.spot ? 7 : 10);
        to('red', out ? 1 : 0, 6);
        // 변론 없이 바로 쫓아내는 판에서도 끈은 개표 때 감깁니다
        to('rope', beat === 'bound' || (beat === 'on' && age > 1.6) ? (bare || !focus ? 0 : 1) : beat === 'free' || out ? s.rope : 0, 2.4);
        const dead = f.ghosts.length || (out && focus && age > 1.1);
        to('ghost', dead ? 1 : 0, 2.2); to('rise', dead ? 1 : 0, 1.1);
        if (f.mark) { if (markId !== f.mark.id) { markId = f.mark.id; s.mark = 0; } to('mark', 1, 9); } else to('mark', 0, 8);
        masks.want([...(focus ? [focus] : []), ...(f.mark && f.mark !== focus ? [f.mark] : []), ...f.ghosts], src, w / (ap.frame.w || 1), h / (ap.frame.h || 1), f.now, ap.tracks);
      }
      // 카메라 그림은 초당 30번까지만
      if (view && !view.lost && f.now - drawnAt > 26) {
        drawnAt = f.now;
        if (!night) {
          const k = 0.5, a = Math.round(W * k), b = Math.round(H * k);
          if (matte.width !== a || matte.height !== b) { matte.width = a; matte.height = b; }
          mg.globalCompositeOperation = 'source-over'; mg.fillStyle = '#000'; mg.fillRect(0, 0, a, b);
          mg.globalCompositeOperation = 'lighter';
          if (r) stamp(f.focus, r, '255,0,0', k, false);
          for (const g of f.ghosts) stamp(g, screen(g), '0,255,0', k, true);
          if (f.beat === 'out' && r && s.ghost > 0) stamp(f.focus, r, '0,255,0', k, true);
          if (f.mark && s.mark > 0.02) stampMark(f.mark, screen(f.mark), k, s.mark);
        }
        view.draw({ el: src, w, h, W, H, now: f.now, night, matte, spot: s.spot, red: s.red, ghost: s.ghost, rise: s.rise, beam: beam || { x: W / 2, y: H * 0.3, w: W * 0.2, b: H } });
      }
      if (night) return;
      if (!view || view.lost) { matte.width = Math.round(W / 2); matte.height = Math.round(H / 2); plain(og, W, H, r, f.ghosts, screen); }
      if (r && s.rope > 0.03 && f.beat) bind(og, f.focus, r, s.rope, f.beat === 'free' ? clamp(age / 1.3 - 0.25, 0, 1) : f.beat === 'out' ? clamp(age / 1.6 - 0.9, 0, 1) : 0, W, H);
    }
  };
}
