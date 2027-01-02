// 발사·장전은 누른 순간에만 처리한다. 길게 누르기와 브라우저 합성 click은 무시한다.
export function bindPress(button, act) {
  const down = new Set();
  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || down.has(event.pointerId)) return;
    event.preventDefault();
    down.add(event.pointerId);
    try { button.setPointerCapture?.(event.pointerId); } catch {}
    button.classList.add('on');
    act();
  });
  const up = (event) => {
    down.delete(event.pointerId);
    if (!down.size) button.classList.remove('on');
  };
  for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) {
    button.addEventListener(type, up);
  }
  return () => {
    down.clear();
    button.classList.remove('on');
  };
}
