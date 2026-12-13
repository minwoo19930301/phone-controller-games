const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'public');

function* pages(folder) {
  for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, item.name);
    if (item.isDirectory()) yield* pages(file);
    else if (item.name.endsWith('.html')) yield file;
  }
}

test('Every controller, game and selector loads the double-tap rule before game styles', () => {
  for (const file of pages(root)) {
    const html = fs.readFileSync(file, 'utf8');
    const firstStyle = html.match(/<style\b|<link\b[^>]*\brel="stylesheet"[^>]*>/i);
    assert.match(firstStyle?.[0] || '', /href="\/common\/touch\.css"/, path.relative(root, file));
  }
});

test('Default touch behavior disables double-tap zoom without overriding game controls', () => {
  const css = fs.readFileSync(path.join(root, 'common/touch.css'), 'utf8');
  assert.match(css, /^\*\s*\{\s*touch-action:\s*manipulation\s*;?\s*\}/m);
  assert.doesNotMatch(css, /!important/);
});

test('All phone controllers load the mobile zoom fallback once', () => {
  for (const file of pages(path.join(root, 'play'))) {
    const html = fs.readFileSync(file, 'utf8');
    assert.equal(html.match(/<script defer src="\/common\/touch-guard\.js">/g)?.length, 1, file);
  }
});

// Exercise the actual guard with timestamps and touch sequences, without timers.
function guard(tag, parent = tag) {
  const document = new EventTarget();
  document.createElement = () => ({});
  document.head = { appendChild() {} };
  const code = fs.readFileSync(path.join(root, 'common/touch-guard.js'), 'utf8');
  require('node:vm').runInNewContext(code, { document, navigator: { maxTouchPoints: 5 } });
  const target = {
    matches: s => s.split(/, */).includes(tag),
    closest: s => s.split(/, */).includes(parent),
  };
  function emit(type, time, data) {
    const e = Object.assign(new Event(type, { cancelable: true }), data);
    Object.defineProperties(e, { target: { value: target }, timeStamp: { value: time } });
    document.dispatchEvent(e);
    return e;
  }
  function tap(time, { x = 30, fingers = 1, drag = 0, handled = false } = {}) {
    const point = { clientX: x, clientY: 10 };
    const down = emit('pointerdown', time, { pointerType: 'touch' });
    assert.equal(down.defaultPrevented, false);
    if (handled) down.preventDefault(); // A pad consumes pointerdown after capture.
    emit('touchstart', time, { touches: Array(fingers).fill(point) });
    if (drag) emit('touchmove', time + 10, { touches: [{ ...point, clientX: x + drag }] });
    assert.equal(emit('pointerup', time + 30).defaultPrevented, false);
    return emit('touchend', time + 30, { changedTouches: [point], touches: [] }).defaultPrevented;
  }
  return { tap, emit };
}

test('Cancel only nearby repeated taps on backgrounds and pointer-driven pads', () => {
  for (const tag of ['body', 'canvas', 'div']) {
    const { tap } = guard(tag);
    assert.equal(tap(0), false);
    assert.equal(tap(120, { x: 33, handled: tag === 'div' }), true);
    assert.equal(tap(230, { x: 160 }), false);
    assert.equal(tap(800, { x: 160 }), false);
  }
});

test('Dragging, multitouch and cancellation break a tap sequence', () => {
  const { tap, emit } = guard('canvas');
  assert.equal(tap(0), false);
  assert.equal(tap(80, { drag: 60 }), false);
  assert.equal(tap(160), false);
  assert.equal(tap(240, { fingers: 2 }), false);
  assert.equal(tap(320), false);
  emit('touchcancel', 360);
  assert.equal(tap(400), false);
});

test('Allow both native clicks, including nested icons and switch labels', () => {
  for (const parent of ['button', 'input', 'label', 'a', '[role=switch]']) {
    const { tap, emit } = guard('span', parent);
    assert.equal(tap(0), false);
    assert.equal(tap(140, { handled: true }), false);
    assert.equal(emit('click', 180).defaultPrevented, false);
    assert.equal(emit('dblclick', 181).defaultPrevented, true);
  }
});
