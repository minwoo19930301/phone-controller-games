// Estimate change in speed over a short stroke. Never integrate position across
// strokes: a small gravity bias would quickly become a large phantom movement.
const MAX_GAP = 65; // ms
const NOISE = 0.85; // m/s²
// "linear" is gravity-free acceleration, preferably in world coordinates.
// Limit each interval to the acceleration shared by *both* endpoints. This
// rejects a single bad reading and prevents a stop cancelling the earlier peak.
export function measureStroke(samples, since = -Infinity) {
  let prev = null, peak = null, speed = 0;
  let vx = 0, vy = 0, vz = 0;
  for (const m of samples) {
    if (m.t < since) continue;
    const a = prev?.linear, b = m.linear;
    const elapsed = prev ? m.t - prev.t : 0;
    if (!a || !b || elapsed > MAX_GAP || prev.local !== m.local) {
      vx = vy = vz = 0;
    } else if (elapsed > 0) {
      const x = a[0]+b[0], y = a[1]+b[1], z = a[2]+b[2];
      const length = Math.hypot(x,y,z);
      const amount = Math.min(42, Math.hypot(...a), Math.hypot(...b), length/2) - NOISE;
      if (amount > 0) {
        const scale = amount * Math.min(elapsed, 40) / (1000 * length);
        vx += x * scale;
        vy += y * scale;
        vz += z * scale;
        const delta = Math.hypot(vx,vy,vz);
        if (delta > speed) { speed = delta; peak = m; }
      }
    }
    prev = m;
  }
  return { speed, peak };
}

export const hasLinearAcceleration = event => Boolean(xyz(event?.acceleration));
const xyz = v => v && [v.x,v.y,v.z].every(Number.isFinite) ? [v.x,v.y,v.z] : null;

// Prefer the browser's linear acceleration. If only acceleration including
// gravity is supplied, remove gravity *after* rotating into the world frame.
export function createMotionReader(toWorld) {
  let gravity = 0, sign = 1;
  return {
    get gravity() { return gravity; },
    get sign() { return sign; },
    read(event, q, rotation) {
      const direct = xyz(event.acceleration);
      const total = xyz(event.accelerationIncludingGravity);
      const world = total && q ? toWorld(q, total) : null;
      if (world && rotation < 60 && Math.abs(Math.hypot(...world) - 9.81) < 1.8 && Math.abs(world[1]) > 7) {
        gravity = gravity ? gravity * .92 + world[1] * .08 : world[1];
        sign = gravity < 0 ? -1 : 1;
      }
      if (direct && !q) return { linear: direct, local: true };
      if (direct) return { linear: toWorld(q, direct).map(a => a * sign), local: false };
      if (world && gravity) return {
        linear: [world[0]*sign, world[1]*sign - 9.81, world[2]*sign], local: false
      };
      return { linear: null, local: false };
    }
  };
}
