// 산 넘어 산의 동작 목록과 본보기 모양. 좌표는 화면 방향(x 오른쪽, y 아래)입니다. 판정(recognize.mjs)과 그림(아이콘)이 같이 씁니다.
const TAU = Math.PI * 2;
const fn = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const starPts = () => [0, 2, 4, 1, 3, 0].map((k) => [Math.sin((k * TAU) / 5), -Math.cos((k * TAU) / 5)]);
const spiral = (turns) => fn(96, (u) => { const a = u * TAU * turns, r = 0.1 + 0.9 * u; return [r * Math.sin(a), -r * Math.cos(a)]; });
const heart = () => fn(64, (u) => {
  const t = u * TAU;
  return [16 * Math.sin(t) ** 3 / 16, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16];
});

// closed: 어느 점에서 시작해도 됩니다. pts: 꺾은선(촘촘한 곡선도 꺾은선으로). extra: 같은 동작으로 쳐 주는 다른 그리기.
export const SHAPES = {
  circle: { closed: true, pts: fn(48, (u) => [Math.sin(u * TAU), -Math.cos(u * TAU)]) },
  triangle: { closed: true, pts: [[0, -1], [0.95, 0.72], [-0.95, 0.72], [0, -1]] },
  square: { closed: true, pts: [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]] },
  star: { closed: true, pts: starPts() },
  heart: { closed: true, pts: heart() },
  eight: { closed: true, pts: fn(64, (u) => [0.55 * Math.sin(2 * u * TAU), -Math.cos(u * TAU)]), extra: [fn(64, (u) => [Math.sin(u * TAU), 0.55 * Math.sin(2 * u * TAU)])] },
  zigzag: { closed: false, pts: [[-1.2, 0.6], [-0.6, -0.6], [0, 0.6], [0.6, -0.6], [1.2, 0.6]] },
  bolt: { closed: false, pts: [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]] },
  spiral: { closed: false, pts: spiral(2.4), extra: [spiral(2), spiral(2.9)] },
  updown: { closed: false, pts: [[0, -1], [0, 1], [0, -1]], extra: [[[0, -1], [0, 1], [0, -1], [0, 1], [0, -1]], [[0, -1], [0, 1], [0, -1], [0, 1]]] },
  leftright: { closed: false, pts: [[-1, 0], [1, 0], [-1, 0]], extra: [[[-1, 0], [1, 0], [-1, 0], [1, 0], [-1, 0]], [[-1, 0], [1, 0], [-1, 0], [1, 0]]] }
};
export const SHAPE_IDS = Object.keys(SHAPES);
export const SPECIAL_IDS = ['stab', 'twist'];
export const MOVES = [...SHAPE_IDS, ...SPECIAL_IDS];
export const NAMES = {
  circle: '동그라미', triangle: '세모', square: '네모', star: '별', heart: '하트', eight: '8자', zigzag: '지그재그',
  bolt: '번개 Z', spiral: '소용돌이', updown: '위아래', leftright: '좌우', stab: '콕 찌르기', twist: '비틀기'
};
export const COLORS = {
  circle: '#6fe3ff', triangle: '#ffb14d', square: '#8dff8a', star: '#ffe45c', heart: '#ff6f9f', eight: '#c79bff', zigzag: '#ff8d5c',
  bolt: '#fff06a', spiral: '#5cf2c8', updown: '#7db4ff', leftright: '#ff9ad5', stab: '#ff6a6a', twist: '#b0f05c'
};

// ---------- 그림 ----------
const arc = (cx, cy, r, a0, a1, n = 24) => fn(n, (u) => { const a = a0 + (a1 - a0) * u; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
const SPECIAL_STROKES = {
  stab: [arc(0, -0.72, 0.3, 0, TAU), [[0, -0.22], [0, 1]], [[-0.42, 0.22], [0, -0.22], [0.42, 0.22]], [[-0.62, 0.5], [-0.62, 1]], [[0.62, 0.5], [0.62, 1]]],
  twist: [arc(0, 0, 0.92, -0.25 * TAU, 0.34 * TAU), [[-0.72, 0.89], [-0.49, 0.78], [-0.56, 0.52]], arc(0, 0, 0.92, 0.45 * TAU, 0.68 * TAU), [[-0.2, -0.5], [0.2, -0.5], [0.2, 0.5], [-0.2, 0.5], [-0.2, -0.5]]]
};
// 동작 그림을 꺾은선 묶음(-1~1)으로
export function strokes(id) {
  if (SPECIAL_STROKES[id]) return SPECIAL_STROKES[id];
  const p = SHAPES[id] ? SHAPES[id].pts : SHAPES.circle.pts;
  if (id === 'updown') return [[[0, -1], [0, 1]], [[-0.3, -0.68], [0, -1], [0.3, -0.68]], [[-0.3, 0.68], [0, 1], [0.3, 0.68]]];
  if (id === 'leftright') return [[[-1, 0], [1, 0]], [[-0.68, -0.3], [-1, 0], [-0.68, 0.3]], [[0.68, -0.3], [1, 0], [0.68, 0.3]]];
  const m = Math.max(...p.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y))));
  return [p.map(([x, y]) => [x / m, y / m])];
}
export function iconSvg(id, color = COLORS[id] || '#fff', width = 9) {
  const d = strokes(id).map((s) => 'M' + s.map(([x, y]) => `${(x * 50).toFixed(1)} ${(y * 50).toFixed(1)}`).join('L')).join('');
  return `<svg viewBox="-62 -62 124 124" aria-hidden="true"><path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
