import { measureStroke } from '../common/linear-motion.mjs';

const clamp01 = x => Math.max(0, Math.min(1, x));
export const SHORT_LIFT = 7; // degrees above the calibrated rod position
export const FOLLOW_THROUGH_MS = 65;

// Cast only on the return movement. A raised rod can still be used for aiming.
// When a line is out leave the larger re-cast gesture separate from a hookset.
export function releaseDrop(lift, waiting, releaseDeg) {
  return waiting ? lift - releaseDeg : Math.max(6, lift - Math.min(releaseDeg, lift * .30));
}

// Some browsers send an all-zero acceleration object while the raw sensor
// continues to update. Prefer a gravity-corrected reading in that case. An
// absent raw stream must stay absent, not masquerade as a measured standstill.
export function readCastMotion(reader, event, q, rotation) {
  const a = event.acceleration;
  if (!a || !Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(a.z) ||
      (a.x === 0 && a.y === 0 && a.z === 0)) {
    const g = event.accelerationIncludingGravity;
    if (!g || (g.x === 0 && g.y === 0 && g.z === 0)) return { linear: null, local: false };
    return reader.read({ accelerationIncludingGravity: g }, q, rotation);
  }
  return reader.read(event, q, rotation);
}

// Motion and orientation can be sampled and delivered independently.
// Resolve the pose at measurement time once the follow-through has arrived.
// Even 35 ms of skew can otherwise subtract several m/s² from a normal cast
// when rotating gravity into world coordinates. Never bridge a long pause.
export function alignCastMotion(reader, samples, poses) {
  let i = 0;
  return samples.map(m => {
    while (i + 1 < poses.length && poses[i + 1].t <= m.t) i++;
    const a = poses[i], b = poses[i + 1];
    let q;
    if (a && b && a.t < m.t && b.t - a.t <= 100) {
      const u = (m.t - a.t) / (b.t - a.t);
      // q and -q mean the same orientation. Follow the short arc at 0°/360°.
      const sign = a.q.reduce((sum, x, k) => sum + x * b.q[k], 0) < 0 ? -1 : 1;
      const mix = a.q.map((x, k) => x * (1 - u) + sign * b.q[k] * u);
      const scale = 1 / Math.hypot(...mix);
      q = mix.map(x => x * scale);
    } else if (a && Math.abs(m.t - a.t) <= 55) q = a.q;
    return { t: m.t, ...readCastMotion(reader, m, q, m.rot) };
  });
}

// A fast sweep can span just two motion callbacks. Integrating only their
// overlap loses most of the impulse. Also measure the acceleration sustained
// in one direction for at least 24 ms. One spike or a reversal cannot count.
function sustainedAcceleration(sweep) {
  let peak = 0;
  for (let i = 0; i < sweep.length; i++) {
    const start = sweep[i], a = start.linear;
    if (!a) continue;
    let shared = Math.hypot(...a), high = shared;
    if (shared === 0) continue;
    const scale = 1 / shared;
    for (let j = i + 1; j < sweep.length; j++) {
      const next = sweep[j], b = next.linear, dt = next.t - start.t;
      if (!b || start.local !== next.local || dt > 90) break;
      const aligned = (a[0]*b[0] + a[1]*b[1] + a[2]*b[2]) * scale;
      shared = Math.min(shared, aligned);
      if (shared <= 0) break;
      high = Math.max(high, aligned);
      if (dt < 24) continue;
      // A curved impulse sampled at 20 Hz often has one reading on the
      // shoulder and one near the peak. Using only the smaller reading can
      // turn the very same swing into a 3 m or 14 m cast. Only interpolate
      // when the readings corroborate one another along the sweep axis.
      const support = clamp01((shared / high - .31) / .24);
      const strength = shared + (high - shared) * support * (.76 + .2 * clamp01((dt - 24) / 56));
      peak = Math.max(peak, strength);
      break;
    }
  }
  return peak;
}

function orientationPower(lift, peakDps, elapsed) {
  const arc = clamp01((lift - 14) / 28);
  const sweep = clamp01((peakDps - 194) / 226);
  // Reject a wrist snap lasting just one or two frames. Without linear
  // readings, keep placements local and cap plausible full casts at 59%.
  if (peakDps > 650 && elapsed < 84) return .012;
  return .012 + .58 * arc * sweep * clamp01((elapsed - 58) / 32);
}

function sparseSupport(samples, sweep, start) {
  // Below ~21 Hz the acceleration peak may lie entirely between callbacks.
  // Allow a bounded orientation estimate only on a confirmed slow stream
  // and a forward stroke. Never use it to override a measured reversal.
  const recent = samples.filter(m => m.t >= start - 350 && m.t <= start + 120);
  if (recent.length < 4 || recent.at(-1).t - recent[0].t < 47 * (recent.length - 1)) return 0;
  let peak = 0, dir = null;
  for (const { linear: a } of sweep) {
    if (!a || Math.hypot(...a) < 2) continue;
    if (dir && dir[0] * a[0] + dir[1] * a[1] + dir[2] * a[2] < 0) return 0;
    dir ??= a;
    peak = Math.max(peak, Math.hypot(...a));
  }
  return clamp01((peak - 5) / 4) * .85;
}

// Only use the forward sweep, never the preceding lift or a hookset.
export function castPower(samples, topAt, releaseAt, lift, peakDps) {
  const start = Math.max(topAt - 12, releaseAt - 260);
  // Some browsers interleave rotation-only callbacks. Count time between
  // actual readings; a missing value is different from a measured zero.
  // Both stroke estimators still enforce their time-gap and direction gates.
  const sweep = samples.filter(s => s.linear && s.t >= start && s.t <= releaseAt + FOLLOW_THROUGH_MS);
  const fallback = orientationPower(lift, peakDps, releaseAt - topAt);
  if (!sweep.length) return fallback;
  const { speed } = measureStroke(sweep);
  // Keep gentle placement below the assist threshold. For short sweeps,
  // 10–13 m/s² should still land in mid-water even at 20–30 Hz.
  const effort = (sustainedAcceleration(sweep) - 4.5) / 15;
  const x = clamp01(Math.max((speed - .22) / 2.45, effort));
  return Math.max(.012 + .988 * x * x * (3 - 2*x), fallback * sparseSupport(samples, sweep, start));
}
