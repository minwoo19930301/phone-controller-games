// 획 데이터: 폰이 보내는 점 묶음을 큰 화면이 받아 쌓는 순수 규칙. 좌표는 0~1000 정수(정사각 캔버스), 번호로 겹쳐 받아도 같은 결과(멱등)입니다.
// 폰 → 화면 이벤트
//   stroke { r, i, o, c, w, e, p:[x,y,...], d }   r 턴 번호, i 획 번호, o 이 획에서 이미 보낸 점 개수(점 = 쌍), c 색 번호, w 굵기 번호, e 지우개, d 끝남
//   undo   { r, n }  획을 n개만 남김     clear { r }  모두 지움
export const BRUSH = [6, 16, 34]; // 굵기(1000 기준 선 두께)
export const COLORS = ['#1b1b1f', '#ef3b36', '#ff9f1c', '#ffd23f', '#2bb673', '#2f80ed', '#8e44ad', '#8d5a3b'];
export const PAPER = '#fffdf6';
export const MAX_STROKES = 400;
export const MAX_POINTS = 1500; // 한 획당 점 수 상한

export function newDrawing(r = 0) { return { r, strokes: [] }; }
const intIn = (v) => Math.max(0, Math.min(1000, Math.round(Number(v) || 0)));

/** stroke 묶음 반영. 반영했으면 true, 건너뛰었으면 false(턴이 다르거나 점이 중간에 비었을 때) */
export function applyStroke(dr, m) {
  if (!m || m.r !== dr.r || !Array.isArray(m.p)) return false;
  const i = Number(m.i);
  if (!(i >= 0) || i > dr.strokes.length || i >= MAX_STROKES) return false;
  const o = Number(m.o) || 0;
  let s = dr.strokes[i];
  if (!s) {
    if (o !== 0) return false;
    s = { c: Math.max(0, Math.min(COLORS.length - 1, Number(m.c) | 0)), w: Math.max(0, Math.min(BRUSH.length - 1, Number(m.w) | 0)), e: m.e ? 1 : 0, p: [], d: 0 };
    dr.strokes[i] = s;
  }
  else if (o === 0) { // 다시 받는 첫 묶음: 색·굵기·지우개도 새 값으로 덮어씁니다
    s.c = Math.max(0, Math.min(COLORS.length - 1, Number(m.c) | 0)); s.w = Math.max(0, Math.min(BRUSH.length - 1, Number(m.w) | 0)); s.e = m.e ? 1 : 0;
  }
  if (o * 2 > s.p.length) return false;
  const pts = m.p.slice(0, 600).map(intIn);
  if (pts.length % 2) pts.pop();
  s.p = s.p.slice(0, o * 2).concat(pts).slice(0, MAX_POINTS * 2);
  if (m.d) s.d = 1;
  return true;
}
export function applyUndo(dr, m) {
  if (!m || m.r !== dr.r) return false;
  dr.strokes.length = Math.max(0, Math.min(dr.strokes.length, Number(m.n) | 0));
  return true;
}
export function applyClear(dr, m) {
  if (!m || m.r !== dr.r) return false;
  dr.strokes.length = 0;
  return true;
}
/** 폰이 다시 붙었을 때 다 보내기: 획마다 점 300개씩 끊어서, 끝에 undo(n) 으로 남는 획 수를 맞춥니다. */
export function resendMessages(r, strokes) {
  const out = [];
  strokes.forEach((s, i) => {
    const n = s.p.length / 2;
    if (!n) { out.push({ ev: 'stroke', d: { r, i, o: 0, c: s.c, w: s.w, e: s.e ? 1 : 0, p: [], d: s.d ? 1 : 0 } }); return; }
    for (let o = 0; o < n; o += 300) {
      const end = Math.min(n, o + 300);
      out.push({ ev: 'stroke', d: { r, i, o, c: s.c, w: s.w, e: s.e ? 1 : 0, p: s.p.slice(o * 2, end * 2), d: end >= n && s.d ? 1 : 0 } });
    }
  });
  out.push({ ev: 'undo', d: { r, n: strokes.length } });
  return out;
}
export const pointCount = (dr) => dr.strokes.reduce((a, s) => a + s.p.length / 2, 0);

/** 캔버스에 그리기(브라우저에서만 호출). size 는 그릴 정사각 한 변(px). 점 사이는 중간점 곡선으로 부드럽게. */
export function paintStrokes(ctx, strokes, size, bg = PAPER) {
  const k = size / 1000;
  ctx.save();
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    const p = s.p;
    if (!p || p.length < 2) continue;
    ctx.strokeStyle = s.e ? bg : COLORS[s.c] || COLORS[0];
    ctx.fillStyle = ctx.strokeStyle;
    const lw = BRUSH[s.w] * k;
    ctx.lineWidth = lw;
    if (p.length < 4) { ctx.beginPath(); ctx.arc(p[0] * k, p[1] * k, lw / 2, 0, Math.PI * 2); ctx.fill(); continue; }
    ctx.beginPath();
    ctx.moveTo(p[0] * k, p[1] * k);
    for (let j = 2; j < p.length - 2; j += 2) {
      ctx.quadraticCurveTo(p[j] * k, p[j + 1] * k, ((p[j] + p[j + 2]) / 2) * k, ((p[j + 1] + p[j + 3]) / 2) * k);
    }
    ctx.lineTo(p[p.length - 2] * k, p[p.length - 1] * k);
    ctx.stroke();
  }
  ctx.restore();
}

/** 봇이 그릴 간단한 도형 몇 개(원, 별, 집, 물결, 나선...). rng 로 위치·종류를 정합니다. 반환: 획 목록 [{c,w,e,p}] */
export function botDrawing(rng) {
  const R = (a, b) => a + rng() * (b - a);
  const out = [];
  const circle = (cx, cy, r, c, w, n = 36) => { const p = []; for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; p.push(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r)); } out.push({ c, w, e: 0, p }); };
  const line = (x1, y1, x2, y2, c, w) => { const p = []; for (let i = 0; i <= 12; i++) p.push(Math.round(x1 + ((x2 - x1) * i) / 12), Math.round(y1 + ((y2 - y1) * i) / 12)); out.push({ c, w, e: 0, p }); };
  const kind = Math.floor(rng() * 4);
  const c1 = Math.floor(R(0, COLORS.length)), c2 = Math.floor(R(0, COLORS.length));
  if (kind === 0) { circle(500, 480, R(180, 300), c1, 1); circle(420, 420, 22, 0, 1, 12); circle(580, 420, 22, 0, 1, 12); line(400, 580, 600, 580, 1, 1); }
  else if (kind === 1) { const p = []; for (let i = 0; i <= 10; i++) { const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5; p.push(Math.round(500 + Math.cos(a) * 320), Math.round(520 + Math.sin(a) * 320)); } out.push({ c: c1, w: 1, e: 0, p }); }
  else if (kind === 2) { line(250, 520, 750, 520, c1, 1); line(250, 520, 250, 820, c1, 1); line(750, 520, 750, 820, c1, 1); line(250, 820, 750, 820, c1, 1); line(230, 520, 500, 220, c2, 2); line(500, 220, 770, 520, c2, 2); }
  else { const p = []; for (let i = 0; i <= 40; i++) p.push(Math.round(100 + i * 20), Math.round(500 + Math.sin(i / 3) * R(100, 160))); out.push({ c: c1, w: 2, e: 0, p }); circle(300, 300, 80, c2, 0, 20); }
  return out;
}
