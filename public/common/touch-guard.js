// Some mobile webviews still zoom despite viewport limits and manipulation.
(() => {
  if (!navigator.maxTouchPoints && !('ontouchstart' in window)) return;

  // Allow scrolling on both axes. Game-specific rules still win on pads and
  // scroll panels. The icon inside a button should follow that button's rule.
  const style = document.createElement('style');
  style.textContent = `
    *, button, label, input { touch-action: pan-x pan-y }
    button *, label * { touch-action: inherit }
  `;
  document.head.appendChild(style);

  const active = { capture: true, passive: false };
  const passive = { capture: true, passive: true };
  const cancel = e => { if (e.cancelable) e.preventDefault(); };
  document.addEventListener('dblclick', cancel, active);
  document.addEventListener('gesturestart', cancel, active);

  // WebKit can smart-zoom without sending dblclick. Cancelling touchend also
  // suppresses the trusted click, so only do it on backgrounds, canvases and
  // pads whose pointerdown was already handled by the game.
  const distance = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  let down, start, previous;
  function reset() { down = start = previous = null; }
  document.addEventListener('pointerdown', e => {
    down = e.pointerType === 'touch' ? e : null;
  }, passive);
  document.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return reset();
    start = { point: e.touches[0], time: e.timeStamp };
  }, passive);
  document.addEventListener('touchmove', e => {
    if (start && distance(start.point, e.touches[0]) > 10) reset();
  }, passive);
  document.addEventListener('touchcancel', reset, passive);
  document.addEventListener('touchend', e => {
    if (!start || e.touches.length || e.changedTouches.length !== 1 ||
        e.timeStamp - start.time > 350) return reset();
    const point = e.changedTouches[0];
    if (distance(start.point, point) > 10) return reset();
    const handled = down?.target === e.target && down.defaultPrevented;
    down = start = null;
    const repeat = previous && e.timeStamp - previous.time <= 350 &&
      distance(previous.point, point) <= 40;
    previous = { point, time: e.timeStamp };
    if (!repeat || e.target.closest('button, input, label, select, textarea, a, [role=button], [role=switch], [contenteditable]')) return;
    if (handled || e.target.matches('html, body, main, section, canvas')) cancel(e);
  }, active);
})();
