// Sensor thresholds in degrees per second. Difficulty affects detection and
// aim assistance, but the same physical swing has the same power at every level.
export const TRIGGER_DPS = { easy: 150, normal: 210, hard: 300 };
export function swingPower(peakDps, peakAcceleration) {
  const speed = Math.max(0, Math.min(1, (peakDps - TRIGGER_DPS.easy) / (880 - TRIGGER_DPS.easy)));
  // Linear acceleration refines the middle of the range. A wrist flick can
  // still reach full power on a phone without an accelerometer reading.
  const acceleration = Number.isFinite(peakAcceleration) ? Math.max(0, Math.min(1, peakAcceleration / 24)) : speed;
  return 0.05 + 0.95 * (speed + (acceleration - speed) * 0.6 * speed * (1 - speed));
}

// Player-relative position: -1 is left and +1 is right, for either end of the table.
export const CONTROL_WIDTH = 0.9;
export function positionMetres(position) {
  return Number.isFinite(position) ? Math.max(-1, Math.min(1, position)) * CONTROL_WIDTH : 0;
}
export function handAt(ballRight, playerPosition = 0, dominantHand = 'right') {
  const relative = (ballRight - positionMetres(playerPosition)) * (dominantHand === 'left' ? -1 : 1);
  return relative < -0.1 ? 'back' : 'fore';
}
export function handZoneAt(ballRight, playerPosition = 0, dominantHand = 'right') {
  const relative = (ballRight - positionMetres(playerPosition)) * (dominantHand === 'left' ? -1 : 1);
  return relative < -0.24 ? 'back' : relative > 0.04 ? 'fore' : 'any';
}
// Phones cannot measure where the player stands, so tilt steering is coarse.
// On easy and normal the body slides part of the way toward the incoming ball,
// like an auto-run. Steering still decides which side you lean to; the assist
// only closes part of the gap, capped in metres. Hard keeps the raw position.
// Automatic mode (null position) already follows the ball and stays null.
export const TRACK = { easy: { pull: 0.6, max: 0.5 }, normal: { pull: 0.4, max: 0.32 }, hard: { pull: 0, max: 0 } };
export function trackedPosition(ballRight, position, difficulty = 'normal') {
  if (!Number.isFinite(position)) return position;
  const t = TRACK[difficulty] ?? TRACK.normal;
  if (!Number.isFinite(ballRight) || !t.pull) return position;
  const body = positionMetres(position);
  const shift = Math.max(-t.max, Math.min(t.max, (ballRight - body) * t.pull));
  return Math.max(-1, Math.min(1, (body + shift) / CONTROL_WIDTH));
}
// Small misses remain playable, especially on easy; poor positioning is not
// silently corrected to the other side of the table.
export function reachQuality(ballRight, position, difficulty = 'normal') {
  if (!Number.isFinite(position)) return 1;
  const reach = { easy: 0.72, normal: 0.52, hard: 0.40 }[difficulty] ?? 0.52;
  return Math.max(0.25, 1 - Math.max(0, Math.abs(ballRight - positionMetres(position)) - reach) * 1.3);
}

// The screen is the red rubber. Both players send axes relative to their own
// table end. Crossing the edge of the paddle should not flicker between faces.
export function faceHand(fc, previous = 'auto') {
  if (!axis(fc)) return previous;
  return fc[2] > 0.2 ? 'fore' : fc[2] < -0.2 ? 'back' : previous;
}
function axis(v) {
  return Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) && Math.abs(Math.hypot(...v) - 1) < 0.02;
}
export function validPose(s, fc) {
  return axis(s) && axis(fc) && Math.abs(s[0] * fc[0] + s[1] * fc[1] + s[2] * fc[2]) < 0.02;
}
// A left-handed player's forehand is on the left, but uses the same rubber.
export function strokeSide(hand, dominantHand) {
  if (hand !== 'fore' && hand !== 'back') return 0;
  return (hand === 'fore' ? 1 : -1) * (dominantHand === 'left' ? -1 : 1);
}
// Orientation and motion events arrive at different rates. Keep the measured
// face at peak speed, including the stable hand when crossing edge-on.
export function poseAtPeak(samples, t) {
  let nearest = null;
  for (const sample of samples) {
    if (sample.t > t + 30) break;
    if (!nearest || Math.abs(sample.t - t) < Math.abs(nearest.t - t)) nearest = sample;
  }
  return nearest;
}
