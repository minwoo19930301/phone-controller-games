import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../public/pingpong/physics.js', import.meta.url));
const { BALL_R, STRIDE, TABLE, SERVE, fwdOf, serveTiming, serveToss, sampleFlight, lateContactTime,
  simulate, aimShot, planContact } = await import('data:text/javascript;base64,' + src.toString('base64'));

test('the toss clears one metre and meets the paddle on descent after about 0.78s', () => {
  const start = 2.75;
  const { flight, t, p } = serveToss([-0.21, TABLE.y + 0.1, -TABLE.halfL - 0.08], start);
  let peak = 0;
  for (let i = 0; i < flight.n; i++) peak = Math.max(peak, flight.buf[i * STRIDE + 1] - TABLE.y);
  assert.ok(peak > 1 && peak < 1.1);
  assert.ok(t - start > 0.75 && t - start < 0.8);
  assert.ok(Math.abs(p[1] - TABLE.y - 0.48) < 1e-6);
  assert.ok(sampleFlight(flight, t).v[1] < 0);
  const late = lateContactTime(flight, flight.events.length, t, t + 0.3, TABLE.y + SERVE.minH);
  assert.ok(late > t && sampleFlight(flight, late).p[1] >= TABLE.y + 0.4);
});

test('serve cues and input tolerance expand together without changing rally timing', () => {
  for (const [window, lead] of [[0.44, 0.56], [0.33, 0.47], [0.12, 0.48]]) {
    const rally = Object.freeze({ window, lead, perfect: 0.07, good: 0.16 });
    const serve = serveTiming(rally);
    assert.equal(serve.window, window + 0.1);
    assert.equal(serve.lead, lead + 0.1);
    assert.ok(serve.perfect > rally.perfect && serve.good > rally.good && serve.good < serve.window);
  }
});

function netClearance({ buf, n }) {
  for (let j = STRIDE; j < n * STRIDE; j += STRIDE) {
    const z0 = buf[j + 2 - STRIDE], z1 = buf[j + 2];
    if (z0 * z1 > 0) continue;
    const y0 = buf[j + 1 - STRIDE], y1 = buf[j + 1];
    return y0 + (y1 - y0) * z0 / (z0 - z1) - TABLE.y - TABLE.netH - BALL_R;
  }
  assert.fail('serve did not cross the net');
}

function serve({ side = 0, power, spin = 'none', aim = 0, h = SERVE.contactH, x = -0.21 }) {
  const p = [x, TABLE.y + h, -fwdOf(side) * (TABLE.halfL + 0.08)];
  const shot = aimShot({ side, p, power, aim, spin, spinAmt: 1, spinSide: Math.sign(x),
    q: 1, hand: 'fore', serve: true, rng: () => 0.5 });
  const flight = simulate(p, shot.v, shot.w);
  return { speed: Math.hypot(...shot.v), flight, clearance: netClearance(flight) };
}

test('a moderate serve is slower, arcs over the net and gives the receiver a full second', () => {
  const soft = serve({ power: 0 });
  const medium = serve({ power: 0.5 });
  const fast = serve({ power: 1 });
  assert.ok(soft.speed + 0.65 < medium.speed && medium.speed + 0.65 < fast.speed);
  assert.ok(medium.speed > 4.7 && medium.speed < 5.2);
  assert.ok(medium.clearance > 0.25 && medium.clearance < 0.35);
  assert.ok(medium.flight.events[1].t > 0.7 && medium.flight.events[1].t < 0.8);
  const receive = planContact(medium.flight, 1, 1);
  assert.ok(receive.t > 1 && receive.t < 1.15);
  assert.ok(soft.flight.events[1].z + 0.7 < fast.flight.events[1].z);
});

test('both ends, spins and late serves bounce once per court before a legal return', () => {
  for (const side of [0, 1]) for (const spin of ['none', 'top', 'back', 'side']) {
    for (const power of [0, 0.5, 1]) for (const h of [SERVE.contactH, SERVE.minH]) {
      for (const x of [-0.32, 0.32]) for (const aim of [-45, 45]) {
        const { flight, clearance } = serve({ side, power, spin, aim, h, x });
        const context = JSON.stringify({ side, power, spin, aim, h, x });
        const [first, second] = flight.events;
        assert.deepEqual([first.type, first.side, second.type, second.side], ['table', side, 'table', 1 - side], context);
        assert.ok(clearance >= 0.11, context);
        const receive = planContact(flight, 1 - side, 1);
        assert.ok(receive && receive.t > second.t, context);
      }
    }
  }
});
