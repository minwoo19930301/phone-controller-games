// 사람 가르기 모델의 결과에서 한 사람의 몸 모양만 잘라 냅니다. 순수 계산, DOM 없음.
export const BW = 72, BH = 90;
export const WIDE = 0.9, TOP = -0.06, TALL = 1.12; // 키를 1 로 본 격자의 폭·위·높이
const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const soft = new Float32Array(BW * BH), mark = new Uint8Array(BW * BH), queue = new Int32Array(BW * BH);

// m: 사람일 확률(w×h). box: 그 그림 안의 상자(0~1) { x, y, w, h, tall }, others: 같이 보이는 사람 [{ x, y, w, h, front: 앞에 서 있음 }]
// 돌려주는 값: { data(BW×BH, 0~255), area: 몸통 자리를 채운 비율, off: 몸통 가운데가 상자 가운데에서 벗어난 만큼(키 비율) }
export function cutBody(m, w, h, box, others = []) {
  const data = new Uint8Array(BW * BH), tall = box.tall || box.h, cx = box.x + box.w / 2, foot = box.y + box.h;
  const at = (u, v) => { // 두 점 사이를 이어 읽습니다
    const x = Math.max(0, Math.min(w - 1.001, u * w - 0.5)), y = Math.max(0, Math.min(h - 1.001, v * h - 0.5)), i = x | 0, j = y | 0, a = x - i, b = y - j, n = j * w + i;
    return (m[n] * (1 - a) + m[n + 1] * a) * (1 - b) + (m[n + w] * (1 - a) + m[n + w + 1] * a) * b;
  };
  for (let j = 0; j < BH; j++) {
    const v = box.y + tall * (TOP + TALL * (j + 0.5) / BH), gone = step(foot, foot + 0.05 * tall, v);
    const near = others.filter((o) => v > o.y - 0.02 && v < o.y + o.h + 0.02);
    for (let i = 0; i < BW; i++) {
      const u = cx + tall * WIDE * ((i + 0.5) / BW - 0.5), d = Math.abs(u - cx) / box.w;
      let a = u < 0 || v < 0 || u > 1 || v > 1 ? 0 : step(0.35, 0.8, at(u, v)) * (1 - gone);
      // 겹친 사람과는 앞에 선 쪽이 더 넓게 갖도록 나눕니다.
      for (const o of near) if (a > 0) a *= step(-0.1, 0.14, Math.abs(u - o.x - o.w / 2) / o.w * (o.front ? 0.72 : 1.4) - d * (o.front ? 1.1 : 0.9));
      soft[j * BW + i] = a;
    }
  }
  // 몸통에서 이어진 곳만 이 사람입니다.
  mark.fill(0);
  let head = 0, tail = 0, area = 0, want = 0, sx = 0, sn = 0;
  const row = (y) => Math.max(0, Math.min(BH, Math.round((y - TOP) / TALL * BH))), col = (x) => Math.max(0, Math.min(BW, Math.round((x / WIDE + 0.5) * BW)));
  const add = (i) => { if (!mark[i] && soft[i] > 0.12) { mark[i] = 1; queue[tail++] = i; } };
  for (let j = row(0.2); j < row(0.48); j++) for (let i = col(-0.06); i < col(0.06); i++) { want++; if (soft[j * BW + i] > 0.6) { area++; add(j * BW + i); } }
  while (head < tail) { const i = queue[head++], x = i % BW; if (x > 0) add(i - 1); if (x < BW - 1) add(i + 1); if (i >= BW) add(i - BW); if (i < BW * (BH - 1)) add(i + BW); }
  for (let i = 0; i < data.length; i++) if (mark[i]) data[i] = soft[i] * 255;
  for (let j = row(0.2); j < row(0.44); j++) for (let i = col(-0.17); i < col(0.17); i++) if (mark[j * BW + i]) { const s = soft[j * BW + i]; sx += s * ((i + 0.5) / BW - 0.5) * WIDE; sn += s; }
  return { data, area: want ? area / want : 0, off: sn > 30 ? sx / sn : 0 };
}
export const bodyRect = (box) => { const t = box.tall || box.h; return { x: box.x + box.w / 2 - t * WIDE / 2, y: box.y + t * TOP, w: t * WIDE, h: t * TALL }; };
