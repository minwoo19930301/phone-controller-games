import { COLORS, BRUSH, PAPER, MAX_STROKES, MAX_POINTS, paintStrokes } from './strokes.mjs';
import { register, t } from '/common/i18n.js';
import { haptics } from '/common/haptics.js';

register({ en: {
  '연습 그림판': 'Practice canvas', '그림 도구': 'Drawing tools', '펜 색상': 'Pen color',
  '검정': 'Black', '빨강': 'Red', '주황': 'Orange', '노랑': 'Yellow', '초록': 'Green',
  '파랑': 'Blue', '보라': 'Purple', '갈색': 'Brown', '가늘게': 'Thin', '중간 굵기': 'Medium',
  '굵게': 'Thick', '지우개': 'Eraser', '되돌리기': 'Undo', '모두 지우기': 'Clear all'
} });
const colorNames = ['검정', '빨강', '주황', '노랑', '초록', '파랑', '보라', '갈색'];
const sizes = ['가늘게', '중간 굵기', '굵게'];
const icons = {
  erase: '<path d="m4 16 9-11a2 2 0 0 1 3-.2l4 3.5a2 2 0 0 1 .2 2.8L13 20H7zM9 10l7 6M12 20h9"/>',
  undo: '<path d="M4 9h10a6 6 0 0 1 0 12h-4M9 4 4 9l5 5"/>',
  clear: '<path d="M4 6h16M10 3h4M6 6l1 15h10l1-15M10 10v7m4-7v7"/>'
};

// Practice can run on the screen or on one phone. Keep the local pen separate
// from the host's copy so a point is never appended twice in local play.
export function createPracticePad(root, send) {
  const pad = document.createElement('div');
  pad.className = 'practice-pad';
  pad.innerHTML = '<div class="pp-sheet"><canvas></canvas></div><div class="pp-tray" role="group"><div class="pp-colors" role="group"></div><div class="pp-tools"></div></div>';
  root.replaceChildren(pad);
  const canvas = pad.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const sheet = pad.querySelector('.pp-sheet');
  const palette = pad.querySelector('.pp-colors');
  const tools = pad.querySelector('.pp-tools');
  canvas.setAttribute('aria-label', t('연습 그림판'));
  palette.setAttribute('aria-label', t('펜 색상'));
  pad.querySelector('.pp-tray').setAttribute('aria-label', t('그림 도구'));

  let round = null, strokes = [], active = null, frame = 0;
  let color = 0, width = 1, eraser = false;
  const tick = () => haptics.tick({ silent: true, noFlash: true });
  function repaint() {
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      paintStrokes(ctx, strokes, canvas.width, PAPER);
    });
  }
  function resize() {
    const size = Math.floor(Math.min(sheet.clientWidth, sheet.clientHeight));
    if (!size) return;
    const pixels = Math.round(size * Math.min(devicePixelRatio || 1, 3));
    canvas.style.width = canvas.style.height = size + 'px';
    if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
    repaint();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(sheet);
  resize();

  function button(parent, label, select, icon) {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = t(label);
    b.setAttribute('aria-label', b.title);
    b.innerHTML = icon
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[icon] + '</svg>'
      : '<i></i>';
    b.addEventListener('click', () => {
      finishStroke();
      select();
      markTools();
      tick();
    });
    parent.appendChild(b);
    return b;
  }
  const swatches = COLORS.map((ink, i) => {
    const b = button(palette, colorNames[i], () => { color = i; eraser = false; });
    b.style.setProperty('--ink', ink);
    return b;
  });
  const brushes = BRUSH.map((_, i) => {
    const b = button(tools, sizes[i], () => { width = i; eraser = false; });
    b.style.setProperty('--nib', [6, 11, 17][i] + 'px');
    return b;
  });
  const erase = button(tools, '지우개', () => { eraser = !eraser; }, 'erase');
  const undo = button(tools, '되돌리기', () => {
    strokes.pop();
    send('undo', { r: round, n: strokes.length });
    repaint();
  }, 'undo');
  const clear = button(tools, '모두 지우기', () => {
    strokes = [];
    send('clear', { r: round });
    repaint();
  }, 'clear');
  function markTools() {
    swatches.forEach((b, i) => b.setAttribute('aria-pressed', String(!eraser && i === color)));
    brushes.forEach((b, i) => b.setAttribute('aria-pressed', String(!eraser && i === width)));
    erase.setAttribute('aria-pressed', String(eraser));
    undo.disabled = clear.disabled = !strokes.length;
    canvas.classList.toggle('pp-erasing', eraser);
  }
  markTools();

  // The stroke protocol limits a message to 300 pairs. Keep pen motion smooth
  // locally and batch new pairs for the remote display at approximately 30 Hz.
  function flush(final) {
    if (!active) return;
    const { line, index } = active;
    const count = line.p.length / 2;
    if (!final && count === active.sent) return;
    do {
      const o = active.sent;
      const end = Math.min(o + 300, count);
      const p = line.p.slice(o * 2, end * 2);
      active.sent = end;
      send('stroke', { r: round, i: index, o, c: line.c, w: line.w, e: line.e, p, d: final && end === count ? 1 : 0 });
    } while (active && active.sent < count);
  }
  function finishStroke(event) {
    if (!active || (event && event.pointerId !== active.id)) return;
    active.line.d = 1;
    flush(true);
    active = null;
  }
  function addPoints(event) {
    if (!active || active.id !== event.pointerId) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const points = active.line.p;
    const batch = event.getCoalescedEvents?.();
    const quantize = v => Math.max(0, Math.min(1000, Math.round(v * 1000)));
    for (const e of batch?.length ? batch : [event]) {
      if (points.length >= MAX_POINTS * 2) break;
      const x = quantize((e.clientX - rect.left) / rect.width);
      const y = quantize((e.clientY - rect.top) / rect.height);
      if (points.length && Math.abs(x - points.at(-2)) + Math.abs(y - points.at(-1)) < 3) continue;
      points.push(x, y);
    }
    repaint();
  }
  canvas.addEventListener('pointerdown', e => {
    if (round == null || active || e.button !== 0 || strokes.length >= MAX_STROKES) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const line = { c: color, w: width, e: eraser ? 1 : 0, p: [], d: 0 };
    active = { id: e.pointerId, sent: 0, index: strokes.length, line };
    strokes.push(line);
    addPoints(e);
    markTools();
    flush(false);
    tick();
  });
  canvas.addEventListener('pointermove', addPoints);
  canvas.addEventListener('pointerup', e => { addPoints(e); finishStroke(e); });
  canvas.addEventListener('pointercancel', finishStroke);
  canvas.addEventListener('lostpointercapture', finishStroke);
  const timer = setInterval(() => flush(false), 33);
  return {
    setDrawing(drawing) {
      active = null;
      round = drawing.r;
      strokes = drawing.strokes.map(s => ({ ...s, p: s.p.slice() }));
      eraser = false;
      markTools();
      resize();
    },
    destroy() {
      active = null;
      observer.disconnect();
      clearInterval(timer);
      cancelAnimationFrame(frame);
      pad.remove();
    }
  };
}
