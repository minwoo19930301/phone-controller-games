import { measureStroke } from '../common/linear-motion.mjs';

const clamp01 = x => Math.max(0, Math.min(1, x));
export const SHORT_LIFT = 7; // degrees above the calibrated rod position

// Cast only on the return movement. A raised rod can still be used for aiming.
// When a line is out leave the larger re-cast gesture separate from a hookset.
export function releaseDrop(lift, waiting, releaseDeg) {
  return waiting ? lift - releaseDeg : Math.max(6, lift - Math.min(releaseDeg, lift * .30));
}

// Only use the forward sweep, never the preceding lift or a hookset.
// The angular speed validates the gesture. It cannot add distance on a
// phone reporting linear acceleration, even when that reading is zero.
export function castPower(samples, topAt, releaseAt, lift, peakDps) {
  const start = Math.max(topAt - 12, releaseAt - 185);
  const sweep = samples.filter(s => s.t >= start && s.t <= releaseAt + 65);
  if (!sweep.some(m => m.linear)) {
    // Orientation-only hardware: small gestures stay local at any speed.
    const arc = clamp01((lift - 14) / 58);
    return .012 + .58 * arc * clamp01((peakDps - 75) / 570);
  }
  const { speed } = measureStroke(sweep);
  const x = clamp01((speed - .22) / 2.45);
  return .012 + .988 * x * x * (3 - 2*x);
}
