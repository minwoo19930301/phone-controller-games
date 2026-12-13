// DeviceMotion rotationRate, degrees/s. The phone's long axis (beta) controls
// hook only. Learn the swing plane from the backswing so either hand works.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const rate = x => Number.isFinite(x) ? clamp(x, -1200, 1200) : 0;
const MIN_PEAK = { easy: 135, normal: 155, hard: 175 };
const BACK_DEG = 24;
const FORWARD_DEG = 33;
const HOOK_WINDOW_MS = 170;

export function swingSpeed(peak, threshold) {
  return 16 + 24 * clamp((peak - threshold) / (710 - threshold), 0, 1);
}

// Only sustained, one-way wrist motion around release counts. Integrate a
// fixed time window (including partial samples), independent of sensor rate.
function releaseSpin(samples, now) {
  let angle = 0, total = 0, activeMs = 0, count = 0, last = 0;
  for (const { t, ms, twist } of samples) {
    const overlap = Math.min(ms, HOOK_WINDOW_MS - (now - t));
    if (overlap <= 0 || Math.abs(twist) < 28) continue;
    const d = clamp(twist, -270, 270) * overlap / 1000;
    angle += d;
    total += Math.abs(d);
    activeMs += overlap;
    count++;
    last = t;
  }
  const a = Math.abs(angle);
  if (count < 2 || now - last > 100 || activeMs < 48 || a <= 5 || a < total * .68) return 0;
  return Math.sign(angle) * clamp((a - 5) / 27, 0, 1);
}

export class BowlingSwing {
  constructor() { this.reset(); }

  reset() {
    this.st = 'idle';
    this.lastT = null;
    this.a = this.g = this.back = this.forward = this.peak = this.progress = 0;
    this.backRoll = 0;
    this.arm = false;
    this.samples = [];
  }

  cancel() {
    const missed = this.arm || this.back > 12;
    this.reset();
    return missed ? { missed: true } : null;
  }

  // Returns a single { release: { speed, spin, quality } } on the falling
  // edge of a valid forward stroke. A timeout always cancels, never rolls.
  update(r, t, level = 'normal') {
    if (!Number.isFinite(t) || !r) return this.cancel();
    if (this.lastT === null) { this.lastT = t; return null; }
    const ms = t - this.lastT;
    if (ms <= 0) return null;
    if (ms > 95) return this.cancel();
    this.lastT = t;
    const dt = ms / 1000;
    const k = 1 - Math.exp(-ms / 24);
    this.a += (rate(r.alpha) - this.a) * k;
    this.g += (rate(r.gamma) - this.g) * k;
    const mag = Math.hypot(this.a, this.g);
    if (this.st === 'idle') {
      if (mag < 65) return null;
      this.st = 'back';
      this.start = this.active = t;
      this.ax = this.a / mag;
      this.az = this.g / mag;
    }
    const signed = this.a * this.ax + this.g * this.az;
    if (this.st === 'back') {
      if (t - this.start > 1250 || t - this.active > 380) return this.cancel();
      if (signed > 35) {
        this.active = t;
        this.back += signed * dt;
        this.backRoll += clamp(rate(r.beta), -signed * .15, signed * .15) * dt;
        this.arm = this.back >= BACK_DEG && t - this.start >= 100;
        if (t - this.start >= 65 && this.back >= 8) this.progress = .45 * Math.min(1, this.back / BACK_DEG);
      }
      if (signed > -48) return null;
      if (!this.arm || -signed < mag * .55) return this.cancel();
      this.st = 'fwd';
      this.start = t;
      this.side = 0;
    }

    if (t - this.start > 880) return this.cancel();
    const v = Math.max(0, -signed);
    this.forward += v * dt;
    this.side += Math.abs(this.g * this.ax - this.a * this.az) * dt;
    this.progress = .45 + .52 * Math.min(1, this.forward / Math.max(FORWARD_DEG, this.back));
    // A tilted grip leaks some of both strokes into beta. Remove only
    // the matching component, without creating roll or reversing its sign.
    const wrist = rate(r.beta);
    const drift = -v * this.backRoll / this.back;
    const twist = wrist - clamp(drift, Math.min(0, wrist), Math.max(0, wrist));
    this.samples.push({ t, ms, twist });
    while (t - this.samples[0].t >= HOOK_WINDOW_MS) this.samples.shift();
    if (v > this.peak) { this.peak = v; this.peakT = t; }
    const threshold = MIN_PEAK[level] ?? MIN_PEAK.normal;
    if (v > 30 && (this.peak < threshold || v > this.peak * .67 || t - this.peakT < 24)) return null;
    if (this.forward < FORWARD_DEG || this.peak < threshold || t - this.start < 100 ||
        this.samples.length < 4 || this.side > this.forward) return this.cancel();

    const release = {
      speed: swingSpeed(this.peak, threshold),
      spin: releaseSpin(this.samples, t),
      quality: clamp(1 - this.side / this.forward, 0, 1)
    };
    this.reset();
    return { release };
  }
}
