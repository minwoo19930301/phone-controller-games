// 네컷 꾸미기: 펜 색·굵기, 스티커 목록, 낙서·스티커 그리기와 누르기 판정.
// 큰 화면과 폰이 같이 씁니다. 좌표는 판에 대한 비율(0~1)을 10000 배 한 정수로 주고받습니다(가볍고 기기마다 같음).
//
// 낙서  { t:'draw', id, sh, slot, c: 색, w: 굵기(판 너비 비율), b: BRUSHES의 id, p: [x0,y0,x1,y1,...] }
// 스티커 { t:'stk',  id, sh, slot, k: 스티커 키, x, y(중심, 0~1), s: 크기(판 너비 비율), r: 회전(라디안) }

import { t as T } from '/common/i18n.js';
import { EMOJI_FONT, SANS, ANTON, rrect, starPath, sparkPath } from './frames.js';

export const Q = 10000; // 좌표 정수 배율

export const PEN_COLORS = ['#ffffff', '#16161a', '#ff4f7b', '#ff9f1c', '#ffe14f', '#5ee07a', '#3ab4ff', '#a271ff'];
export const PEN_SIZES = [
  { id: 's', label: '가늘게', w: 0.0075 },
  { id: 'm', label: '보통', w: 0.015 },
  { id: 'l', label: '굵게', w: 0.028 }
];
export const BRUSHES = [
  { id: 'pen', label: '펜' },
  { id: 'neon', label: '네온' },
  { id: 'rainbow', label: '무지개' },
  { id: 'marker', label: '형광펜' },
  { id: 'stars', label: '별가루' },
  { id: 'dots', label: '점선' },
  { id: 'outline', label: '테두리' }
];

// 이모지는 기기 글꼴로, 글자 스티커는 직접 그려 어느 기기에서나 같은 모양이 되게 합니다.
export const STICKERS = [
  { k: 'heart', e: '❤️' }, { k: 'sparkle', e: '✨' }, { k: 'love', e: '🥰' }, { k: 'cool', e: '😎' },
  { k: 'lol', e: '🤣' }, { k: 'wow', e: '😲' }, { k: 'crown', e: '👑' }, { k: 'ribbon', e: '🎀' },
  { k: 'star', e: '⭐' }, { k: 'bunny', e: '🐰' }, { k: 'bear', e: '🐻' }, { k: 'cat', e: '🐱' },
  { k: 'flower', e: '🌸' }, { k: 'fire', e: '🔥' }, { k: 'party', e: '🎉' }, { k: 'v', e: '✌️' },
  { k: 'hearts', e: '💕' }, { k: 'hundred', e: '💯' }, { k: 'rainbow', e: '🌈' }, { k: 'clover', e: '🍀' },
  { k: 'w-bff', word: 'BFF', bg: '#ff4f7b', fg: '#ffffff', anton: true },
  { k: 'w-love', word: 'LOVE', bg: '#ffffff', fg: '#ff3d77', anton: true },
  { k: 'w-best', word: '최고!', bg: '#ffe14f', fg: '#1a1400' },
  { k: 'w-omg', word: 'OMG', bg: '#3ab4ff', fg: '#ffffff', anton: true },
  { k: 'w-cheese', word: '치즈~', bg: '#ffffff', fg: '#ff8a1f' },
  { k: 'w-us', word: '우리 사이', bg: '#a271ff', fg: '#ffffff' }
];
export const STICKER = Object.fromEntries(STICKERS.map((s) => [s.k, s]));

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** 정수 좌표 배열 → [[x,y], ...] (판 단위) */
function pointsOf(p, W, H) {
  const out = [];
  for (let i = 0; i + 1 < p.length; i += 2) out.push([(p[i] / Q) * W, (p[i + 1] / Q) * H]);
  return out;
}

function strokePath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 2) { ctx.lineTo(pts[1][0], pts[1][1]); return; }
  // 가운데 점을 이어 부드럽게
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last[0], last[1]);
}

// 그린 영역의 긴 축으로 색을 펼치면 세로선이나 제자리에서 그린 작은 원도 무지개가 된다.
function rainbow(ctx, pts, lw, color) {
  let [x0, y0] = pts[0], x1 = x0, y1 = y0;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const fill = x1 - x0 >= y1 - y0
    ? ctx.createLinearGradient(x0 - lw / 2, 0, x1 + lw / 2, 0)
    : ctx.createLinearGradient(0, y0 - lw / 2, 0, y1 + lw / 2);
  const first = Math.max(0, PEN_COLORS.indexOf(color) - 2);
  for (let i = 0; i < 6; i++) fill.addColorStop(i / 5, PEN_COLORS[2 + (i + first) % 6]);
  return fill;
}

// 입력 간격이나 화면 해상도에 관계없이 판 위의 같은 거리에 별을 찍는다.
function stardust(ctx, pts, lw, color) {
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i-1][0], pts[i][1] - pts[i-1][1]);
  const gap = Math.max(lw * 3.5, length / 512);
  let index = 0;
  function stamp(x, y) {
    const a = 2.4 * index++;
    const r = lw * (1.14 + 0.24 * Math.cos(a));
    const alt = Math.sin(a) >= 0 ? 1 : -1;
    starPath(ctx, x, y, r, 0.51, 5, a - Math.PI / 2);
    ctx.lineWidth = lw * 0.22;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.fillStyle = index % 3 ? color : '#ffd349';
    ctx.fill();
    sparkPath(ctx, x + r, y - alt * r, lw * 0.58);
    ctx.fillStyle = index % 2 ? '#fff6ae' : '#fff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x - r * 0.65, y + alt * r * 1.26, lw * 0.21, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  }
  stamp(...pts[0]);
  let next = gap;
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = pts[i-1];
    const dx = pts[i][0] - x, dy = pts[i][1] - y;
    const distance = Math.hypot(dx, dy);
    if (!distance) continue;
    for (; next <= distance; next += gap) stamp(x + dx * next / distance, y + dy * next / distance);
    next -= distance;
  }
}

export function drawStroke(ctx, it, W, H) {
  if (!it.p || it.p.length < 2) return;
  const pts = pointsOf(it.p, W, H);
  const lw = Math.max(1, (it.w || 0.015) * W);
  const color = it.c || '#fff';
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (pts.length > 1) strokePath(ctx, pts);
  function paint(ink, width) {
    if (pts.length === 1) {
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(...pts[0], width / 2, 0, 2 * Math.PI);
      ctx.fill();
    } else {
      ctx.strokeStyle = ink;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  }
  switch (it.b) {
    case 'neon': {
      // shadowBlur는 캔버스 변환의 배율을 자동으로 반영하지 않는다.
      const m = ctx.getTransform();
      ctx.shadowColor = color;
      ctx.shadowBlur = lw * 1.5 * Math.hypot(m.a, m.b);
      paint(color, lw);
      ctx.shadowBlur = 0;
      paint('rgba(255,255,255,.9)', lw * 0.38);
      break;
    }
    case 'rainbow':
      paint(rainbow(ctx, pts, lw, color), lw * 1.45);
      break;
    case 'marker':
      ctx.globalAlpha *= 0.48;
      ctx.lineCap = 'square';
      paint(color, lw * 2.6);
      break;
    case 'stars':
      stardust(ctx, pts, lw, color);
      break;
    case 'dots':
      ctx.setLineDash([lw * 0.01, lw * 2.45]);
      paint(color, lw * 1.23);
      break;
    case 'outline':
      paint(color === '#ffffff' ? '#24182e' : '#fff', lw * 1.95);
      paint(color, lw);
      break;
    default:
      paint(color, lw);
  }
  ctx.restore();
}

/** 글자 스티커 크기(가로, 세로) — 판 단위 */
function wordBox(ctx, st, size) {
  const fs = size * 0.36;
  ctx.font = st.anton ? `400 ${fs}px ${ANTON}` : `900 ${fs}px ${SANS}`;
  const tw = ctx.measureText(T(st.word)).width;
  return { fs, w: tw + fs * 1.15, h: fs * 1.55 };
}

// 이모지 스티커는 칼선 따라 흰 테두리가 있는 비닐 스티커처럼(테두리 + 옅은 광택) 한 번 구워 두고 씁니다.
// 크기는 그릴 때의 실제 화소 크기를 2의 거듭제곱 단계로 맞춰 캐시합니다(매 프레임 다시 굽지 않음).
const stickerCache = new Map();
function emojiSprite(st, px) {
  const n = Math.max(32, Math.min(512, 2 ** Math.ceil(Math.log2(Math.max(1, px)))));
  const key = st.k + '|' + n;
  let c = stickerCache.get(key);
  if (c) return c;
  if (typeof document === 'undefined') return null;
  c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  const fs = n * 0.62;
  const cx = n / 2;
  const cy = n / 2 + n * 0.03;
  g.font = `${fs}px ${EMOJI_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // 1) 흰 칼선: 이모지를 둘레로 여러 번 찍은 뒤 흰색으로 채움
  const b = n * 0.055;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    g.fillText(st.e, cx + Math.cos(a) * b, cy + Math.sin(a) * b);
  }
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, n, n);
  // 칼선 가장자리 아주 옅은 회색(종이 두께)
  g.globalCompositeOperation = 'source-atop';
  const rim = g.createRadialGradient(cx, cy, n * 0.2, cx, cy, n * 0.5);
  rim.addColorStop(0, 'rgba(0,0,0,0)');
  rim.addColorStop(1, 'rgba(90,80,100,.18)');
  g.fillStyle = rim;
  g.fillRect(0, 0, n, n);
  // 2) 이모지
  g.globalCompositeOperation = 'source-over';
  g.fillText(st.e, cx, cy);
  // 3) 비닐 광택: 왼쪽 위 비스듬한 띠(스티커 모양 안에만)
  g.globalCompositeOperation = 'source-atop';
  const gl = g.createLinearGradient(0, 0, n, n);
  gl.addColorStop(0, 'rgba(255,255,255,.34)');
  gl.addColorStop(0.36, 'rgba(255,255,255,.1)');
  gl.addColorStop(0.37, 'rgba(255,255,255,0)');
  gl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gl;
  g.fillRect(0, 0, n, n);
  g.globalCompositeOperation = 'source-over';
  if (stickerCache.size > 160) stickerCache.delete(stickerCache.keys().next().value);
  stickerCache.set(key, c);
  return c;
}

export function drawSticker(ctx, it, W, H, o = {}) {
  const st = STICKER[it.k];
  if (!st) return;
  const size = (it.s || 0.2) * W;
  ctx.save();
  ctx.translate((it.x / Q) * W, (it.y / Q) * H);
  ctx.rotate(it.r || 0);
  if (st.e) {
    const m = ctx.getTransform ? ctx.getTransform() : null;
    const px = size * (m ? Math.hypot(m.a, m.b) : 1) * 1.32;
    const spr = emojiSprite(st, px);
    ctx.shadowColor = 'rgba(0,0,0,.3)';
    ctx.shadowBlur = size * 0.07;
    ctx.shadowOffsetY = size * 0.025;
    if (spr) {
      // 스프라이트 안 이모지(0.62n)가 예전 글자 크기(0.82 size)와 같게
      const d = (size * 0.82) / 0.62;
      ctx.drawImage(spr, -d / 2, -d / 2 + size * 0.01, d, d);
    } else {
      ctx.font = `${size * 0.82}px ${EMOJI_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.e, 0, size * 0.04);
    }
  } else {
    const b = wordBox(ctx, st, size);
    ctx.shadowColor = 'rgba(0,0,0,.3)';
    ctx.shadowBlur = size * 0.07;
    ctx.shadowOffsetY = size * 0.025;
    ctx.fillStyle = st.bg;
    rrect(ctx, -b.w / 2, -b.h / 2, b.w, b.h, b.h / 2);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = Math.max(2, size * 0.035);
    ctx.strokeStyle = st.bg === '#ffffff' ? st.fg : '#ffffff';
    rrect(ctx, -b.w / 2 + ctx.lineWidth / 2, -b.h / 2 + ctx.lineWidth / 2, b.w - ctx.lineWidth, b.h - ctx.lineWidth, b.h / 2);
    ctx.stroke();
    ctx.fillStyle = st.fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(T(st.word), 0, b.fs * (st.anton ? 0.06 : 0.04));
    // 비닐 광택(위쪽 절반 옅은 빛)
    ctx.save();
    rrect(ctx, -b.w / 2, -b.h / 2, b.w, b.h, b.h / 2);
    ctx.clip();
    const gl = ctx.createLinearGradient(0, -b.h / 2, 0, b.h / 2);
    gl.addColorStop(0, 'rgba(255,255,255,.32)');
    gl.addColorStop(0.45, 'rgba(255,255,255,.08)');
    gl.addColorStop(0.46, 'rgba(255,255,255,0)');
    gl.addColorStop(1, 'rgba(0,0,0,.06)');
    ctx.fillStyle = gl;
    ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
    ctx.restore();
  }
  if (o.selected) {
    const half = stickerHalf(ctx, it, W);
    ctx.shadowColor = 'transparent';
    ctx.setLineDash([size * 0.06, size * 0.05]);
    ctx.lineWidth = Math.max(1.5, size * 0.018);
    ctx.strokeStyle = o.color || '#ffffff';
    ctx.strokeRect(-half.w - size * 0.05, -half.h - size * 0.05, (half.w + size * 0.05) * 2, (half.h + size * 0.05) * 2);
  }
  ctx.restore();
}

/** 스티커의 반폭·반높이(회전 전, 판 단위) */
export function stickerHalf(ctx, it, W) {
  const st = STICKER[it.k];
  const size = (it.s || 0.2) * W;
  if (!st || st.e) return { w: size * 0.48, h: size * 0.48 };
  const b = wordBox(ctx, st, size);
  return { w: b.w / 2, h: b.h / 2 };
}

/** (x, y) 판 단위 점이 스티커 안인지 */
export function hitSticker(ctx, it, x, y, W, H, pad = 0) {
  const cx = (it.x / Q) * W;
  const cy = (it.y / Q) * H;
  const a = -(it.r || 0);
  const dx = x - cx;
  const dy = y - cy;
  const lx = dx * Math.cos(a) - dy * Math.sin(a);
  const ly = dx * Math.sin(a) + dy * Math.cos(a);
  const h = stickerHalf(ctx, it, W);
  return Math.abs(lx) <= h.w + pad && Math.abs(ly) <= h.h + pad;
}

/** 꾸미기 하나 그리기 */
export function drawItem(ctx, it, W, H, o) {
  if (it.t === 'draw') drawStroke(ctx, it, W, H);
  else if (it.t === 'stk') drawSticker(ctx, it, W, H, o);
}

/** 판 하나의 꾸미기 전부(들어온 순서대로) */
export function drawItems(ctx, items, W, H, o = {}) {
  for (const it of items) drawItem(ctx, it, W, H, o.selected && o.selected === it.id ? { selected: true, color: o.color } : undefined);
}

/** 받은 꾸미기 값을 안전한 모양으로 다듬습니다(화면이 폰 값을 믿지 않도록). */
export function cleanItem(d, slot) {
  if (!d || typeof d !== 'object') return null;
  const id = String(d.id || '').slice(0, 40);
  if (!id) return null;
  const sh = Number(d.sh) || 0;
  if (d.t === 'stk' || d.k != null) {
    if (!STICKER[d.k]) return null;
    return {
      t: 'stk', id, sh, slot, k: d.k,
      x: clamp(Math.round(Number(d.x) || 0), -2000, Q + 2000),
      y: clamp(Math.round(Number(d.y) || 0), -2000, Q + 2000),
      s: clamp(Number(d.s) || 0.2, 0.04, 1.2),
      r: clamp(Number(d.r) || 0, -20, 20)
    };
  }
  const c = typeof d.c === 'string' && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(d.c) ? d.c : '#ffffff';
  return { t: 'draw', id, sh, slot, c, w: clamp(Number(d.w) || 0.015, 0.002, 0.08), b: BRUSHES.some((b) => b.id === d.b) ? d.b : 'pen', p: [] };
}

/** 점 묶음을 정수 배열로 다듬기 */
export function cleanPoints(p, max = 4000) {
  if (!Array.isArray(p)) return [];
  const out = [];
  for (let i = 0; i + 1 < p.length && out.length < max; i += 2) {
    const x = Math.round(Number(p[i]));
    const y = Math.round(Number(p[i + 1]));
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push(clamp(x, -1000, Q + 1000), clamp(y, -1000, Q + 1000));
  }
  return out;
}
