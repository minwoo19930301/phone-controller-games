// 코스 좌표 s(m) → 3D 위치. 수영 구간은 곧게, 말·달리기 구간은 완만하게 휩니다.
import { S_SWIM_END, S_HORSE_END, COURSE } from './sim.mjs';
const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const centerZ = (s) => 16 * Math.sin((s - S_SWIM_END - 20) / 62) * ease(S_SWIM_END + 12, S_SWIM_END + 90, s) * (1 - ease(COURSE - 110, COURSE - 40, s));
export const heading = (s) => Math.atan2(centerZ(s + 1) - centerZ(s - 1), 2); // +x 에서 +z 쪽으로
// lat: 진행 방향 오른쪽이 +
export function place(s, lat, out) {
  const h = heading(s);
  out.set(s - Math.sin(h) * lat, 0, centerZ(s) + Math.cos(h) * lat);
  return out;
}
export { S_SWIM_END, S_HORSE_END, COURSE };
