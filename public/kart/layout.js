// 카트 화면 분할 칸 계산(three·DOM 없이 계산만 해서 node 에서도 검사합니다).
// 사람 수 n 에 따라 1칸, 좌우 2칸, 2x2, 3x2, 3x3 으로 나눕니다. 남는 칸이 있으면 순위판(board) 한 칸으로 씁니다.
// 남는 칸이 같은 줄에 둘이면(7명) 두 칸을 이어 넓은 순위판 하나로 만듭니다.

export const MAX_VIEWS = 9;

/** n 명일 때 [열, 행] */
export function gridOf(n) {
  if (n <= 1) return [1, 1];
  if (n === 2) return [2, 1];
  if (n <= 4) return [2, 2];
  if (n <= 6) return [3, 2];
  return [3, 3];
}

/**
 * 화면(W x H, CSS px)을 n 명 칸으로 나눕니다.
 * 반환: { players: [[x, y, w, h], ...] (n 개, 왼쪽 위부터 줄 순서), board: [x, y, w, h] | null }
 * 나눠 떨어지지 않는 픽셀은 마지막 열·줄이 가져갑니다(칸 사이에 틈이 생기지 않게).
 */
export function splitCells(n, W, H) {
  const count = Math.max(1, Math.min(MAX_VIEWS, n | 0));
  const [cols, rows] = gridOf(count);
  const xs = [];
  const ys = [];
  for (let c = 0; c <= cols; c++) xs.push(c === cols ? W : Math.floor((W * c) / cols));
  for (let r = 0; r <= rows; r++) ys.push(r === rows ? H : Math.floor((H * r) / rows));
  const cell = (c, r, span = 1) => [xs[c], ys[r], xs[c + span] - xs[c], ys[r + 1] - ys[r]];
  const players = [];
  for (let i = 0; i < count; i++) players.push(cell(i % cols, Math.floor(i / cols)));
  const spare = cols * rows - count;
  let board = null;
  if (spare > 0) {
    const c = count % cols;
    const r = Math.floor(count / cols);
    board = cell(c, r, cols - c); // 마지막 줄의 남은 칸을 모두 이어 붙입니다
  }
  return { players, board };
}

/**
 * 출발 격자 g 번째 자리(0부터): 2대씩 줄을 지어 8m 간격, 왼쪽 줄은 3.5m 더 뒤.
 * 9대면 5줄이라 맨 뒤가 출발선 42.5m 뒤입니다. 출발선 앞 120m 가 거의 곧은 직선이라(방향 차 약 1도) 그대로 둡니다.
 * 반환: { s: 출발선 기준 거리(m, 음수), d: 중심선 옆 거리(m) }
 */
export function gridSpot(g) {
  const row = g >> 1;
  const col = g & 1;
  return { s: -7 - row * 8 - (col ? 0 : 3.5), d: col ? 3.4 : -3.4 };
}
