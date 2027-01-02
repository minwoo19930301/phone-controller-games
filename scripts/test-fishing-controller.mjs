// Replay the actual phone entry point with a deterministic clock and Socket.IO
// events. Sensor events keep the time of measurement even when delivered late.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import * as casting from '../public/fishing/casting.mjs';
import { createMotionReader } from '../public/common/linear-motion.mjs';

const source = path => readFileSync(new URL('../public/' + path, import.meta.url), 'utf8');
const logic = await import('data:text/javascript;base64,' + Buffer.from(source('fishing/logic.js')).toString('base64'));
const script = new vm.Script('"use strict";\n' + source('play/fishing/controller.js').replace(/^import .*$/gm, ''), { filename: 'play/fishing/controller.js' });
const noop = () => {};
function target() {
  const listeners = new EventEmitter();
  const classes = new Set();
  return {
    addEventListener: listeners.on.bind(listeners),
    fire(type, data) {
      const e = { target: this, preventDefault: noop, pointerId: 1, ...data };
      let result;
      for (const fn of listeners.listeners(type)) result = fn(e);
      return result;
    },
    classList: { add: k => classes.add(k), remove: k => classes.delete(k), contains: k => classes.has(k),
      toggle: (k, on) => on ? classes.add(k) : classes.delete(k) },
    style: { setProperty: noop }, dataset: {}, append: noop, prepend: noop, setAttribute: noop, setPointerCapture: noop,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 })
  };
}

async function phone(stage = 'ready') {
  let now = 1000, serial = 0, difficulty;
  const jobs = new Map(), nodes = new Map(), packets = [];
  const schedule = (fn, delay, repeat = false) => {
    jobs.set(++serial, { fn, due: now + delay, repeat: repeat ? delay : 0 });
    return serial;
  };
  const cancel = id => jobs.delete(id);
  function advance(ms) {
    const until = now + ms;
    while (true) {
      let id, job;
      for (const [i, j] of jobs) if (j.due <= until && (!job || j.due < job.due)) { id = i; job = j; }
      if (!job) break;
      now = Math.max(now, job.due);
      if (job.repeat) job.due = now + job.repeat;
      else jobs.delete(id);
      job.fn(now);
    }
    now = until;
  }
  const $ = id => { if (!nodes.has(id)) nodes.set(id, target()); return nodes.get(id); };
  $('sheet').classList.add('hidden');
  const document = { ...target(), hidden: false, documentElement: target(), getElementById: $,
    createElement: target, createElementNS: target, querySelectorAll: () => [] };
  const socket = new EventEmitter();
  socket.volatile = socket;
  socket.timeout = () => socket;
  socket.connect = () => { socket.connected = true; socket.emit('connect'); };
  socket.disconnect = () => { socket.connected = false; socket.emit('disconnect'); };
  socket.on('c2d', packet => packets.push(packet));
  const assign = () => {
    socket.emit('assigned', { game: 'fishing', slot: 1, name: 'P1', color: '#ffe066' });
    socket.emit('display_status', { connected: true });
  };
  const state = st => socket.emit('game_state', { phase: 'open', players: { 1: { state: st, total: 0 } } });
  const env = {
    ...target(), ...casting, ...logic, createMotionReader, document, console, URLSearchParams, navigator: {},
    location: { search: '?room=TEST' }, isSecureContext: true, DeviceOrientationEvent: class {},
    screen: { orientation: target() }, io: () => socket, mountSwitcher: noop, T: s => s,
    performance: { now: () => now }, setTimeout: schedule, clearTimeout: cancel, clearInterval: cancel,
    setInterval: (fn, ms) => schedule(fn, ms, true), requestAnimationFrame: fn => schedule(fn, 1000/60),
    cancelAnimationFrame: cancel, requestMotionPermission: () => 'granted',
    createPhoneSettings: () => ({ attach: noop, mount: noop, onChange: fn => { difficulty = fn; } }),
    createTutorial: () => ({ link: noop, firstTime: () => false, isRunning: () => false }),
    SFX: { 'swing/reel-click': { files: ['click'] } }
  };
  env.window = env;
  script.runInNewContext(env);
  await $('btnStart').fire('click');
  assign();
  state(stage);
  return { $, socket, assign, state, advance, now: () => now, stall: ms => now += ms,
    sent: event => packets.filter(p => p.event === event).map(p => p.data),
    difficulty: key => difficulty({ difficulty: key }), env, document,
    hide(hidden) { document.hidden = hidden; document.fire('visibilitychange'); } };
}

// Wind up by lifting the rod, then return it along a 160 ms cosine arc.
// The two independent streams may have different frequencies and phases.
function swing(p, { hz = 60, oriHz = hz, offset = 0, latency = 0, sign = 1, roll = 0, rest = 22,
  sensor = 'linear', lift = 42, duration = 160, effort = 11.5, stop = 350, start = -1500 } = {}) {
  const base = p.now() - start, events = [];
  for (let t = start; t <= stop; t += 1000/oriHz) events.push({ t, at: t + Math.max(0, -latency), orientation: true });
  if (sensor !== 'none') {
    for (let t = start + offset; t <= stop; t += 1000/hz) events.push({ t, at: t + Math.max(0, latency) });
  }
  const rad = Math.PI / 180;
  for (const { t, at, orientation } of events.sort((a,b) => a.at - b.at)) {
    p.advance(base + at - p.now());
    const timeStamp = base + t;
    const phase = Math.PI * Math.min(1, Math.max(0, t / duration));
    const beta = rest + lift * (t < 0 ? Math.max(0, (t + 300)/300) : (1 + Math.cos(phase))/2);
    if (orientation) {
      p.env.fire('deviceorientation', { timeStamp, alpha: 132, beta, gamma: roll });
    } else {
      const a = effort * Math.sin(phase);
      const vec = (g, force) => {
        const z = sign * (g*Math.cos(beta*rad) - force*Math.sin(beta*rad));
        return { x: -z*Math.sin(roll*rad), y: sign * (g*Math.sin(beta*rad) + force*Math.cos(beta*rad)), z: z*Math.cos(roll*rad) };
      };
      const dps = t < 0 ? (t < -300 ? 0 : lift/.30) : Math.PI*lift*Math.sin(phase)*500/duration;
      p.env.fire('devicemotion', { timeStamp, interval: 1000/hz,
        rotationRate: { beta: sign*dps*Math.cos(roll*rad), gamma: dps*Math.sin(roll*rad) },
        acceleration: sensor === 'linear' ? vec(0, a) : vec(0, 0),
        accelerationIncludingGravity: sensor === 'zeros' ? null : vec(9.81, a) });
    }
  }
}

test('controller reproduces one swing across 20–120 Hz, axis rotations, signs and ±35ms delivery skew', async () => {
  for (const hz of [20, 24, 30, 45, 60, 90, 120]) {
    for (const variant of [
      { sensor: 'linear' }, { sensor: 'gravity', latency: 35 }, { sensor: 'gravity', latency: -35 },
      { sensor: 'gravity', latency: -20, oriHz: 20 }, { sensor: 'zeros' }, { sensor: 'none' }
    ]) {
      const p = await phone();
      for (const f of [0, 1, 2, 3, 4]) {
        const cfg = { ...variant, hz, offset: 1000/hz*f/5, roll: f*36-72, sign: f%2 ? 1 : -1 };
        const zero = ['none', 'zeros'].includes(cfg.sensor);
        for (const motion of [{}, { lift: 13, effort: 3.1, duration: 200 },
          ...(zero ? [] : [{ lift: 60, duration: 95, effort: 0.02 }])]) {
          const n = p.sent('cast').length;
          swing(p, { ...cfg, ...motion });
          const sent = p.sent('cast');
          const d = sent[n];
          const note = JSON.stringify({ cfg, motion, result: d });
          assert.equal(sent.length, n + 1, note);
          assert.ok(d.speed > 0 && Math.abs(d.aim) < 0.1, note);
          if (motion.lift) assert.ok(d.near && d.power < .065, note);
          else assert.ok(!d.near && d.power >= .33 && d.power <= .51, note);
        }
      }
    }
  }
});

test('interrupting the release cancels the cast and allows a new gesture after resuming', async () => {
  for (const why of ['hidden', 'rotate', 'disconnect', 'display', 'recalibrate', 'settings']) {
    const p = await phone();
    swing(p, { stop: 140 });
    assert.equal(p.sent('cast').length, 0);
    if (why === 'hidden') { p.hide(true); p.hide(false); }
    if (why === 'rotate') p.env.screen.orientation.fire('change');
    if (why === 'disconnect') { p.socket.disconnect(); p.socket.connect(); p.assign(); p.state('ready'); }
    if (why === 'display') {
      p.socket.emit('display_status', { connected: false });
      p.socket.emit('display_status', { connected: true });
      p.state('ready');
    }
    if (why === 'recalibrate') p.$('btnRecal').fire('click');
    if (why === 'settings') { p.$('btnSet').fire('click'); p.advance(30); p.$('btnSheetClose').fire('click'); }
    p.advance(350);
    assert.equal(p.sent('cast').length, 0, why);
    swing(p, { start: -2200 });
    assert.equal(p.sent('cast').length, 1, why);
    assert.ok(p.sent('cast')[0].power > .33, why);
  }
});

test('the TV angle clamp does not change how far the hand must move from its calibrated resting pose', async () => {
  for (const rest of [-35, -20, 0, 22, 52, 58, 65, 75]) {
    const p = await phone();
    swing(p, { rest, start: -3600, sensor: 'none' });
    swing(p, { rest, lift: 13, duration: 200, effort: 3.1 });
    const d = p.sent('cast');
    assert.equal(d.length, 2, rest);
    assert.ok(d[0].power > .42 && d[0].power < .55 && !d[0].near, rest);
    assert.ok(d[1].near && d[1].power < .065, rest);
  }
});

test('holding the reel cannot count screen-lock time or resume after the finger is lost', async () => {
  const p = await phone('fight');
  p.$('btnReel').fire('pointerdown');
  p.advance(350);
  const total = p.sent('reel').at(-1).total;
  assert.ok(total > .7 && total < .9);
  p.hide(true);
  p.stall(8000);
  p.hide(false);
  p.advance(350);
  const last = p.sent('reel').at(-1);
  assert.equal(last.rate, 0);
  assert.ok(last.total <= total + .05);
  assert.equal(p.$('btnReel').classList.contains('on'), false);
});

test('a recast from quiet water is one cast, never an early hook followed by a lockout', async () => {
  for (const hz of [20, 24, 30, 45, 60, 90, 120]) {
    for (const sensor of ['linear', 'none']) {
      const p = await phone();
      swing(p, { hz, sensor });
      p.state('wait');
      swing(p, { hz, sensor });
      p.advance(600);
      const casts = p.sent('cast');
      const label = sensor + ' ' + hz;
      assert.equal(p.sent('hookset').length, 0, label);
      assert.equal(casts.length, 2, label);
      assert.ok(casts[1].power >= .33 && Math.abs(casts[0].power - casts[1].power) < .02, label);
    }
  }
});

test('a bite or nibble still treats the upward stroke as an immediate hook', async () => {
  for (const stage of ['wait', 'bite']) {
    const p = await phone(stage);
    swing(p, { stop: -350 });
    if (stage === 'wait') p.socket.emit('cue', { kind: 'nibble' });
    swing(p, { start: -350, stop: -130 });
    assert.equal(p.sent('hookset').length, 1);
    assert.equal(p.sent('hookset')[0].ago, 90);
    swing(p, { start: -130 });
    assert.equal(p.sent('cast').length, 0);
  }
});

test('a vertical tug still works when the gyroscope drops out, unless the phone locks', async () => {
  for (const lock of [false, true]) {
    const p = await phone('bite');
    swing(p, { lift: 0, effort: 0 });
    p.advance(5);
    p.env.fire('devicemotion', { rotationRate: { beta: 5 } });
    p.advance(240);
    for (let i = 0; i <= 4; i++) {
      p.advance(20);
      p.env.fire('deviceorientation', { alpha: 132, beta: 22 + 6*i });
    }
    if (lock) { p.hide(true); p.hide(false); }
    p.advance(150);
    assert.equal(p.sent('hookset').length, lock ? 0 : 1);
    if (!lock) assert.ok(p.sent('hookset')[0].speed >= 250);
  }
});

test('reconnection waits for the new seat, restores calibration and ignores the old hand', async () => {
  const p = await phone('fight');
  swing(p, { lift: 0, effort: 0 });
  p.$('btnReel').fire('pointerdown');
  p.advance(250);
  p.socket.disconnect();
  const n = p.sent('reel').length;
  p.socket.connect();
  p.assign();
  p.$('btnReel').fire('pointerdown');
  p.advance(250);
  assert.equal(p.sent('reel').length, n);
  assert.equal(p.sent('calibrate').length, 1);
  p.state('fight');
  p.advance(350);
  assert.equal(p.sent('calibrate').length, 2);
  assert.equal(p.sent('reel').length, n);
  p.$('btnReel').fire('pointerdown', { pointerId: 2 });
  p.$('btnReel').fire('pointerup', { pointerId: 1 });
  p.advance(350);
  assert.ok(p.sent('reel').at(-1).rate > 2);
  p.$('btnReel').fire('lostpointercapture', { pointerId: 2 });
  p.advance(350);
  assert.equal(p.sent('reel').at(-1).rate, 0);
});

const point = angle => ({ clientX: 100 + 75*Math.cos(angle), clientY: 100 + 75*Math.sin(angle) });

test('a finger circle survives coalesced pointer samples in either direction and ends on capture loss', async () => {
  for (const sign of [-1, 1]) {
    const p = await phone('fight');
    p.difficulty('hard');
    const dial = p.$('dial');
    dial.fire('pointerdown', point(0));
    dial.fire('pointerdown', { pointerId: 2, ...point(2) });
    for (let k = 1; k <= 4; k++) {
      p.advance(90);
      const at = t => point(sign*t*Math.PI/2);
      dial.fire('pointermove', { ...at(k), getCoalescedEvents: () => [at(k-.66), at(k-.33), at(k)] });
    }
    p.advance(80);
    assert.equal(p.sent('reel').at(-1).total, 1);
    dial.fire('lostpointercapture');
    dial.fire('pointermove', point(sign));
    p.advance(350);
    assert.equal(p.sent('reel').at(-1).total, 1);
    assert.equal(p.sent('reel').at(-1).rate, 0);
  }
});

test('the dial centre adds no turns and the twitch button pulls exactly half a turn', async () => {
  const p = await phone('wait');
  const dial = p.$('dial');
  const centre = { clientX: 100, clientY: 100 };
  dial.fire('pointerdown', centre);
  dial.fire('pointermove', point(1.5));
  dial.fire('pointermove', centre);
  dial.fire('pointermove', point(-1));
  dial.fire('pointerup');
  p.advance(150);
  assert.equal(p.sent('reel').length, 0);
  p.$('btnTwitch').fire('pointerdown');
  p.advance(150);
  assert.equal(p.sent('reel')[0].turns, .5);
  p.state('fight');
  p.$('btnTwitch').fire('pointerdown');
  p.advance(250);
  assert.equal(p.sent('reel').at(-1).total, .5);
});

test('alternating orientation-only motion packets do not cut a moderate cast into isolated spikes', async () => {
  for (const hz of [30, 45, 60, 90, 120]) {
    const p = await phone();
    const fire = p.env.fire;
    let index = 0;
    p.env.fire = (type, e) => {
      if (type === 'devicemotion') {
        e.accelerationIncludingGravity = null;
        if (++index % 2 === 0) e.acceleration = null;
      }
      return fire(type, e);
    };
    for (let i = 0; i < 5; i++) {
      swing(p, { hz, offset: 1000/hz*i/5 });
      const d = p.sent('cast').at(-1);
      assert.ok(!d.near && d.power > .21 && d.power < .48, JSON.stringify({ hz, i, d }));
    }
  }
});

test('after reading the joining screen upright, a steady lower grip establishes the casting height once', async () => {
  const p = await phone();
  swing(p, { rest: 65, start: -3200, lift: 0, effort: 0 });
  swing(p, { rest: 22 });
  swing(p, { rest: 22, lift: 13, duration: 200, effort: 3.1 });
  assert.deepEqual(p.sent('calibrate').map(d => d.e0), [45, 22]);
  assert.deepEqual(p.sent('cast').map(d => d.near), [false, true]);
});

test('a short callback stall preserves the cast, a suspended timer cannot fire seconds later', async () => {
  for (const stall of [120, 3000]) {
    const p = await phone();
    swing(p, { stop: 140 });
    p.stall(stall);
    p.advance(150);
    assert.equal(p.sent('cast').length, stall === 120 ? 1 : 0);
  }
});

test('the optional motion reel stops when difficulty hides the control', async () => {
  for (const hz of [20, 60, 120]) {
    const p = await phone('fight');
    p.difficulty('hard');
    swing(p, { lift: 0, effort: 0, hz });
    p.$('btnMotion').fire('click');
    const crank = () => {
      for (let i = 0; i < 2*hz; i++) {
        p.advance(1000/hz);
        const angle = i * 2*Math.PI/hz;
        p.env.fire('deviceorientation', { alpha: 132 - 16*Math.cos(angle), beta: 22 + 16*Math.sin(angle) });
      }
      p.advance(400);
      return p.sent('reel').at(-1).total;
    };
    const total = crank();
    assert.ok(total > 1.4 && total < 1.6);
    p.difficulty('normal');
    assert.equal(crank(), total);
  }
});

test('pre-lock sensor packets from an epoch clock cannot start a new stroke after unlock', async () => {
  const p = await phone();
  p.env.performance.timeOrigin = 1_750_000_000_000;
  swing(p, { lift: 0, effort: 0 });
  p.hide(true);
  p.stall(5000);
  p.hide(false);
  const fire = p.env.fire;
  p.env.fire = (type, e) => fire(type, { ...e, timeStamp: p.env.performance.timeOrigin + e.timeStamp - 4000 });
  swing(p);
  assert.equal(p.sent('cast').length, 0);
  p.env.fire = (type, e) => fire(type, { ...e, timeStamp: p.env.performance.timeOrigin + e.timeStamp });
  swing(p);
  assert.equal(p.sent('cast').length, 1);
});

test('a small upward tug on quiet water stays a tug even while waiting to distinguish a recast', async () => {
  const p = await phone('wait');
  swing(p, { lift: 0, effort: 0 });
  for (let i = 0; i < 12; i++) {
    p.advance(20);
    p.env.fire('deviceorientation', { alpha: 132, beta: 22 + Math.min(4*i, 16) });
  }
  p.advance(500);
  assert.equal(p.sent('cast').length, 0);
  assert.equal(p.sent('hookset').length, 1);
  assert.equal(p.sent('hookset')[0].speed, 200);
});

test('crossing ±180° on the backswing waits for a forward stroke even after pausing to aim', async () => {
  for (const stage of ['ready', 'wait']) {
    for (const hz of [20, 60, 120]) {
      const p = await phone(stage);
      swing(p, { lift: 0, effort: 0, hz });
      const arc = (a, b) => {
        const steps = Math.ceil(hz * .42);
        for (let i = 0; i < steps; i++) {
          p.advance(1000/hz);
          const angle = a + (b - a)*i/(steps - 1);
          p.env.fire('deviceorientation', { alpha: 132, beta: (angle + 180) % 360 - 180 });
        }
      };
      arc(22, 192);
      p.advance(650);
      assert.equal(p.sent('cast').length, 0);
      assert.equal(p.sent('hookset').length, 0);
      arc(192, 22);
      p.advance(200);
      assert.equal(p.sent('cast').length, 1);
      assert.ok(p.sent('cast')[0].power > .4 && p.sent('cast')[0].speed < 500);
    }
  }
});

test('hard mode shows the same lean direction in the arrow and the instruction', async () => {
  const p = await phone('fight');
  const send = side => p.socket.emit('tension', { fish:true, value:.74, dist:10, side });
  const hint = p.$('sideHint');
  p.difficulty('hard');
  for (const [side, lean, cue] of [[1, 'left', '왼쪽'],[-1, 'right', '오른쪽']]) {
    send(side);
    assert.equal(hint.dataset.lean, lean);
    assert.ok(hint.textContent.includes(cue));
  }
  send(0);
  assert.equal(hint.textContent, '');
  send(1);
  p.difficulty('normal');
  assert.equal(hint.dataset.lean, '');
  assert.equal(hint.textContent, '');
});


test('the catch card gives the controls back as soon as the next cast is ready', async () => {
  const p = await phone('fight');
  swing(p, { stop:-450 }); // provide the steady sensor samples before a bite
  p.state('landed');
  p.socket.emit('result', { kind:'catch', species:'koi', fish:'비단잉어', weight:4.8, total:6.54, count:3 });
  const card = p.$('card');
  assert.ok(card.classList.contains('on'));
  p.advance(2000);
  assert.ok(card.classList.contains('on'));
  p.state('ready');
  assert.equal(card.classList.contains('on'),false);
  assert.equal(p.$('gauge').classList.contains('hidden'),false);
});
