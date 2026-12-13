import { measureStroke } from '../common/linear-motion.mjs';

const FULL_SPEED = 2.65; // m/s of sustained acceleration
export const PRE_MS = 90;
const START = { easy: 0.12, normal: 0.16, hard: 0.22 };
const clip = n => Math.max(0, Math.min(1, n));

export function startsStroke(samples, difficulty, gyroTrigger) {
  const latest = samples.at(-1);
  if (!latest) return false;
  if (!latest.linear) {
    // A single missing reading must not turn a wrist twist into a gyro stroke.
    const before = samples.at(-2);
    return latest.rot > gyroTrigger && before?.rot > gyroTrigger && latest.t - before.t < 65 &&
      !samples.some(m => m.t >= latest.t - 180 && m.linear);
  }
  if (Math.hypot(...latest.linear) < 2) return false;
  return measureStroke(samples, latest.t - PRE_MS).speed >= (START[difficulty] ?? START.normal);
}

export function shotStrength(samples, difficulty, gyroTrigger, gyroFull) {
  if (samples.some(m => m.linear)) {
    const { speed, peak } = measureStroke(samples);
    if (!peak || speed < (START[difficulty] ?? START.normal)) return null;
    const raw = speed / FULL_SPEED;
    const x = clip(raw);
    return { peak, speed, raw, power: 0.04 + 0.96 * x * x * (3 - 2 * x) };
  }
  // Rotation-only hardware cannot measure translation. Keep it playable
  // without giving a high-speed change of grip a full-power or overhit score.
  const peak = samples.reduce((best,m) => !best || m.rot > best.rot ? m : best, null);
  if (!peak || peak.rot <= gyroTrigger) return null;
  const power = .06 + .39 * clip((peak.rot - gyroTrigger) / (gyroFull - gyroTrigger));
  return { peak, speed: null, raw: power, power };
}

// One quiet sample between acceleration and braking is not a second stroke.
// A stopped sensor stream may resume with a new motion and no rest samples.
export function createStrokeGate() {
  let last = -Infinity, rest = null, previous = -Infinity, armed = true;
  return function gate(samples, difficulty, tuning, enabled) {
    const { t, rot, linear } = samples.at(-1);
    if (!armed) {
      if (rot < tuning.rearDps && (!linear || Math.hypot(...linear) < 2)) {
        rest ??= t;
        if (t - rest >= 70) armed = true;
      } else rest = null;
      if (t - previous > tuning.cool) armed = true;
    }
    previous = t;
    if (!enabled || !armed || t - last < tuning.rearMs || !startsStroke(samples, difficulty, tuning.trig)) return false;
    armed = false;
    rest = null;
    last = t;
    return true;
  };
}
