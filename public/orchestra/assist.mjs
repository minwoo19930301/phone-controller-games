// 폰에서 온 음을 큰 화면 스피커로 낼 때의 가벼운 보정(DOM·오디오 없이 node 시험 가능).
export const GRID = 0.5; // 박(8분음표)
export const MAX_WAIT_S = 0.12; // 다음 박자가 이만큼 안이면 거기 맞춰 냅니다

/** 다음 격자 박 */
export const nextGrid = (beat) => Math.ceil(beat / GRID - 1e-6) * GRID;
/** 가까운 박자로 살짝 당기기: 지금 소리 낼 시각. 지난 시각으로는 못 당기므로 곧 올 격자만 기다립니다. */
export const snapTime = (now, gridTime) => (gridTime - now > 0 && gridTime - now <= MAX_WAIT_S ? gridTime : now);

const pc = (m) => ((Math.round(m) % 12) + 12) % 12;
/** 곡 파트에서 beat 근처에 울리는 음이름(0~11) 모음. names 파트만 봅니다. */
export function pitchSet(parts, names, beat, slack = 0.25) {
  const out = new Set();
  for (const n of names) for (const [b, d, m] of parts[n] || []) if (b <= beat + slack && b + d > beat - slack * 0.5 && m != null) out.add(pc(m));
  return out;
}
/**
 * 화음에 맞는 음으로: 악보 음(written)이나 화음(chord)에 있으면 그대로,
 * 아니면 두 반음 안의 가장 가까운 화음 음으로 옮깁니다(같은 거리면 아래 음).
 */
export function snapPitch(m, chord, written = new Set()) {
  if (m == null || written.has(pc(m)) || chord.has(pc(m))) return m;
  for (const d of [-1, 1, -2, 2]) if (chord.has(pc(m + d))) return Math.round(m) + d;
  return m;
}
