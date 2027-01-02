// The particle overlay and projected 3D anchors share bottom-aligned coordinates.
export const W = 1920, H = 1080;
export function loungeZoom(n) {
  return 1 + .23 * (1 - Math.log(Math.max(1, n)) / Math.log(20));
}

export function loungeLayout(n, aspect) {
  if (!n) return [];
  const zoom = loungeZoom(n);
  const width = Math.min(W, H * aspect) / zoom;
  const height = Math.min(H, W / aspect) / zoom;
  const capacity = Math.max(3, Math.min(10, Math.round(aspect * 4)));
  const rows = Math.ceil(n / capacity);
  // Keep shrinking across row breaks, even though the new row frees space.
  const span = Math.min(n, capacity) + Math.max(n - capacity, 0) * .11;
  const hand = Math.min(height * .82 / Math.sqrt(1 + .24 * (n - 1)),
    height * .87 / (1 + (rows - 1) * 1.1 + .005 * n), width * 1.12 / span);
  const gap = Math.min(width * .93 / Math.ceil(n/rows), hand * .93);
  return Array.from({ length: n }, (_, i) => {
    const row = i % rows, col = Math.floor(i / rows);
    const count = Math.ceil((n - row) / rows);
    return {
      x: W / 2 + (col - (count - 1) / 2) * gap,
      y: H + .045 * hand - row * hand * 1.1 + (col % 2) * hand * .025,
      height: hand * (1 - row * .045),
      width: gap * .91, row, back: row > 0
    };
  });
}

// Follow the seats from one end of a row to the nearer end of the next.
// Animated x coordinates drift during zoom, so order by the settled layout.
export function nextSeat(people, source) {
  const row = [...people].filter(p=>p.connected && p.seat).sort((a,b)=>
    a.seat.row - b.seat.row || (a.seat.row % 2 ? -1 : 1) * (a.seat.x - b.seat.x));
  const pos = row.indexOf(source);
  return pos < 0 || row.length < 2 ? null : row[(pos+1)%row.length];
}
