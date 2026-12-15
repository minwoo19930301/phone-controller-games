import { LANE_SPEC } from '/rhythm/charts.mjs';

// Track fingers independently so a second thumb never releases a held key.
export function createPad(root, { lanes: initial, onPress, onRelease }) {
  const pointers = new Map();
  let lanes = 0, enabled = true, threshold = Infinity;
  const buttons = [];
  const ac = new AbortController();
  function stamp(e) {
    const now = performance.now();
    return { t: e?.timeStamp > now - 400 && e.timeStamp <= now + 5 ? e.timeStamp : now };
  }
  function press(lane, info = stamp()) {
    if (!enabled || !buttons[lane]) return;
    buttons[lane].classList.add('down');
    onPress(lane, info);
  }
  function release(lane, info = stamp()) {
    if ([...pointers.values()].some(p => p.lane === lane)) return;
    buttons[lane]?.classList.remove('down');
    onRelease(lane, info);
  }
  function releaseAll() {
    pointers.clear();
    buttons.forEach((button,i) => { if (button.classList.contains('down')) release(i); });
  }
  function setLanes(n) {
    if (lanes === n) return;
    releaseAll();
    lanes = n;
    buttons.length = 0;
    for (const { color, glyph } of LANE_SPEC[n]) {
      const button = document.createElement('button');
      button.type='button'; button.className='rhythm-key';
      button.style.setProperty('--key', color);
      button.textContent = glyph;
      buttons.push(button);
    }
    root.replaceChildren(...buttons);
  }
  setLanes(initial);
  const laneAt = x => {
    const r = root.getBoundingClientRect();
    return Math.min(lanes-1, Math.max(0, Math.floor((x-r.left)/r.width*lanes)));
  };
  const listen = (type, fn) => root.addEventListener(type, fn, {signal:ac.signal});
  listen('pointerdown', e => {
    if (!enabled || e.button !== 0) return;
    e.preventDefault();
    const lane = laneAt(e.clientX);
    root.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { lane, x: e.clientX });
    press(lane, stamp(e));
  });
  listen('pointermove', e => {
    const p = pointers.get(e.pointerId);
    if (!p || Math.abs(e.clientX-p.x) < threshold) return;
    const lane = laneAt(e.clientX);
    if (lane === p.lane) return;
    pointers.set(e.pointerId, { lane, x: e.clientX });
    release(p.lane, stamp(e));
    press(lane, stamp(e));
  });
  for (const type of ['pointerup','pointercancel','lostpointercapture']) listen(type, e => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    release(p.lane, stamp(e));
  });
  return {
    setLanes, press, release, releaseAll, get lanes() {return lanes;},
    setEnabled(v) { if (!v) releaseAll(); enabled=v; },
    setSlide(v) { threshold=v; },
    judge(lane,j) {
      if (j !== 'miss' && j !== 'ng') buttons[lane]?.animate?.([{filter:'brightness(1.9)'},{filter:'brightness(1)'}],180);
    },
    destroy() { releaseAll(); ac.abort(); root.replaceChildren(); }
  };
}
