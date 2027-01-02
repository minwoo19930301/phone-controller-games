// Exercise the real mobile controllers without hardware. The browser normally
// provides ES imports from root-relative URLs, DOM events, and a Socket.IO client.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { bindPress } from '../public/play/gun/trigger.mjs';
import { createDipDetector } from '../public/play/gun/reload.mjs';
import * as L from '../public/lasertag/logic.mjs';
import * as optics from '../public/play/lasertag/optics.mjs';

const source = path => readFileSync(new URL('../public/' + path, import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '').replace(/^export /gm, '');

const noop = () => {};
function target() {
  const events = new EventEmitter();
  return {
    addEventListener: events.on.bind(events), removeEventListener: events.off.bind(events),
    dispatch(name, data) {
      const e = { target: this, preventDefault: noop, button: 0, pointerId: 1, ...data };
      return Promise.all(events.listeners(name).map(fn => fn(e)));
    }
  };
}
function element() {
  const names = new Set();
  return {
    ...target(), style: { setProperty: noop }, dataset: {}, children: [],
    classList: { add: k => names.add(k), remove: k => names.delete(k), contains: k => names.has(k),
      toggle: (k, on) => on ? names.add(k) : names.delete(k) },
    get childElementCount() { return this.children.length; },
    appendChild(child) { this.children.push(child); child.parentElement = this; },
    append: noop, insertBefore: noop, querySelectorAll: () => [], querySelector: element,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    getContext: () => new Proxy({}, { get: () => noop }), setPointerCapture: noop
  };
}
function controller(game, room = 'ABCD', socket = new EventEmitter()) {
  const events = [], resources = [], nodes = new Map(), tasks = new Map();
  const $ = id => { if (!nodes.has(id)) nodes.set(id, element()); return nodes.get(id); };
  const document = { ...target(), documentElement: element(), body: element(), getElementById: $, createElement: element, querySelectorAll: () => [] };
  const storage = { getItem: () => null, setItem: noop };
  let now = 1000, serial = 0;
  const schedule = (run, delay) => { tasks.set(++serial, { run, delay }); return serial; };
  const cancel = id => tasks.delete(id);
  const tick = ms => now += ms;
  const timer = delay => [...tasks.values()].find(t => t.delay === delay).run();
  if (!socket.connect) {
    socket.connect = () => { socket.connected = true; socket.emit('connect'); };
    socket.disconnect = () => { socket.connected = false; socket.emit('disconnect'); };
    socket.timeout = () => socket;
    socket.volatile = socket;
    socket.on('c2d', packet => events.push(packet));
  }
  const ap = {
    labels: [], toScreen: box => box,
    camera: { el: { readyState: 0 }, stop: () => resources.push('pause-camera') },
    tracks: [], info: { ms: 10, fps: 25 }, aim: () => null,
    start: noop, load: noop, onFrame(fn) { this.frame = fn; }, cancelRegister: noop,
    openCamera: async face => { resources.push(face); }, setRoster: noop,
    stop: () => resources.push('stop-camera')
  };
  $('ov').getContext = () => new Proxy({
    measureText: () => ({ width: 80 }), roundRect: (x, y, w, h) => ap.labels.push({ x, y, w, h })
  }, { get: (target, key) => target[key] ?? noop });
  class AudioContext {
    state = 'running';
    currentTime = 0;
    createOscillator() { return { connect: noop, start: noop, stop: noop, frequency: { setValueAtTime: noop, exponentialRampToValueAtTime: noop } }; }
    createGain() { return { connect: noop, gain: { setValueAtTime: noop, exponentialRampToValueAtTime: noop } }; }
    createDynamicsCompressor() { return { connect: node => assert.equal(node, 'monitor') }; }
    async suspend() { resources.push('mute'); this.state = 'suspended'; }
    async resume() { resources.push('resume'); this.state = 'running'; }
    async close() { resources.push('close'); this.state = 'closed'; }
  }
  const env = {
    ...target(), document, console, URLSearchParams, localStorage: storage, sessionStorage: storage,
    screen: { orientation: { ...target(), angle: 0 } }, location: { search: '?room=' + room },
    innerWidth: 375, innerHeight: 812, devicePixelRatio: 2, isSecureContext: true,
    navigator: { wakeLock: { request: async () => {
      resources.push('lock'); return { ...target(), release: () => resources.push('unlock') };
    } } },
    requestAnimationFrame: noop, setInterval: schedule, clearInterval: cancel, setTimeout: schedule, clearTimeout: cancel,
    performance: { now: () => now }, matchMedia: () => ({ matches: true }), io: () => socket,
    mountSwitcher: noop, lang: () => 'ko', tr: s => s, t: s => s, requestMotionPermission: () => 'granted',
    createPhoneSettings: () => ({ attach: noop, mount: noop, bindReady: noop, onChange: noop,
      difficulty: () => 'normal', pick: values => values.normal }),
    createTutorial: () => ({ link: noop, setLinkVisible: noop, setColor: noop, isRunning: () => false }),
    haptics: { config: noop, unlock: noop, tick: noop, buzz: noop },
    torch: { mountToggle: noop, pulse: () => resources.push('flash'), release: () => resources.push('release') }, bindPress, createDipDetector,
    ...optics, L, AudioContext, speaker: () => 'monitor', createArPerson: () => ap,
    createSamples: () => ({ preload: noop, play: () => (resources.push('sound'), true) }),
    createGun: () => ({ setColor: noop, setAmmo: noop, select: noop, sway: noop,
      frame: (_now, _light, reload) => { ap.reload = reload; }, setVisible: noop, fire: noop, dispose: () => resources.push('dispose') })
  };
  env.window = env;
  const file = 'play/' + game + '/controller.js';
  const audio = game === 'lasertag' ? source('lasertag/audio.mjs') : '';
  vm.runInNewContext('"use strict";\n' + audio + '\n' + source(file), env, { filename: file });
  const hide = hidden => { document.hidden = hidden; return document.dispatch('visibilitychange'); };
  const join = (rejoined = false) => {
    socket.emit('assigned', { game, slot: 1, name: 'P1', color: '#ffe066', rejoined });
    socket.emit('display_status', { connected: true });
  };
  return { $, socket, env, ap, events, resources, hide, join, timer, tick, tasks,
    sent: event => events.filter(e => e.event === event).map(e => e.data),
    tap: (id, finger = 1) => { $(id).dispatch('pointerdown', { pointerId: finger }); $(id).dispatch('pointerup', { pointerId: finger }); },
    start: () => $('btnStart').dispatch('click') };
}
const gunState = (ammo, reloading = false) => ({ phase: 'playing', stage: 'fight', players: { 1: { ammo, reloading } } });
const round = { phase: 'playing', sub: 'round', left: 60000 };
const duel = { list: [{ s: 1, t: 'A', x: true }, { s: 2, t: 'B', x: true }] };

test('Zombie: every press fires once, including after reconnect with an empty magazine', async () => {
  const { $, socket, start, join, timer, tick, tap, sent, resources, env } = controller('gun');
  await start(); join();
  socket.emit('game_state', gunState(12));
  timer(3000); // Device motion unavailable, switch to touch aiming.
  $('pad').dispatch('pointerdown', { pointerId: 5, clientX: 23, clientY: 71 });
  $('pad').dispatch('pointerdown', { pointerId: 6, clientX: 80, clientY: 10 });
  for (let i = 0; i < 11; i++) tap('btnTrigger');
  $('btnTrigger').dispatch('pointerdown');
  tick(60000);
  $('btnTrigger').dispatch('click');
  env.document.dispatch('keydown', { code: 'Space', repeat: true });
  assert.equal(sent('shoot').length, 12);
  assert.equal(sent('shoot')[0].x, 0.23);
  socket.emit('game_state', gunState(0));
  socket.disconnect();
  tap('btnTrigger', 2); tap('btnReload');
  socket.connect(); join();
  socket.emit('game_state', gunState(0));
  $('btnTrigger').dispatch('pointerup');
  $('pad').dispatch('pointermove', { pointerId: 5, clientX: 1, clientY: 1 });
  assert.equal(env.__gunPhone.FAKE.x, 0.23);
  assert.equal(sent('shoot').length, 12);
  assert.equal(sent('reload').length, 0);
  assert.equal(resources.filter(r => r === 'flash').length, 12);
  tap('btnReload');
  socket.emit('game_state', gunState(0)); // Stale packet before reload acknowledgement.
  tap('btnTrigger');
  assert.equal(sent('shoot').length, 12);
  assert.equal(sent('reload').length, 1);
  socket.emit('game_state', gunState(12));
  tap('btnTrigger');
  assert.equal(sent('shoot').length, 13);
});

test('Zombie: cues, late snapshots and dry taps cannot bring spent rounds back', async () => {
  const { $, socket, start, join, tap, resources, sent } = controller('gun');
  await start(); join();
  socket.emit('game_state', gunState(12));
  for (let i = 0; i < 12; i++) tap('btnTrigger');
  assert.equal($('roundN').textContent, '00');
  socket.emit('cue', { text: 'Wave 2' });
  assert.equal($('roundN').textContent, '00');
  for (const ammo of [12, 7, 3, 0]) {
    socket.emit('game_state', gunState(ammo));
    assert.equal($('roundN').textContent, '00');
    tap('btnTrigger');
  }
  assert.equal(resources.filter(r => r === 'flash').length, 12);
  assert.equal(sent('reload').length, 0);
  tap('btnReload');
  socket.emit('game_state', gunState(0, true));
  socket.emit('game_state', gunState(12));
  assert.equal($('roundN').textContent, '12');
  assert.equal(sent('reload').length, 1);
});

test('Zombie: delayed full magazine does not interrupt a manual reload, including a fast refill', async () => {
  const { $, socket, start, join, tap, sent } = controller('gun');
  await start(); join();
  const full = shots => ({ ...gunState(12), players: { 1: { ammo: 12, reloading: false, shots } } });
  socket.emit('game_state', full(0));
  tap('btnTrigger');
  tap('btnReload');
  socket.emit('game_state', full(0)); // Sent before the shot reached the host.
  tap('btnTrigger');
  assert.equal(sent('shoot').length, 1);
  assert.equal($('roundN').textContent, '–');
  socket.emit('game_state', full(1)); // First snapshot after the refill.
  assert.equal($('roundN').textContent, '12');
  tap('btnTrigger');
  assert.equal(sent('shoot').length, 2);
  assert.equal($('roundN').textContent, '11');
});

test('Zombie: late motion permission while disconnected takes over from touch aiming', async () => {
  const { start, socket, env, join, timer } = controller('gun');
  await start(); join();
  socket.emit('game_state', gunState(11)); timer(3000);
  assert.equal(env.__gunPhone.basis.fake, true);
  socket.disconnect();
  await env.dispatch('deviceorientation', { alpha: 0, beta: 0, gamma: 0 });
  socket.connect(); join();
  assert.ok(env.__gunPhone.basis && !env.__gunPhone.basis.fake);
});

test('Zombie: rejoining skips stale ammo from the cached packet and accepts the live display count', async () => {
  const { $, socket, start, join, tap, timer, sent } = controller('gun');
  await start(); join();
  socket.emit('game_state', gunState(1)); timer(3000);
  tap('btnTrigger');
  socket.disconnect(); socket.connect(); join(true);
  socket.emit('game_state', gunState(1)); // The room cache predates the shot.
  assert.equal($('roundN').textContent, '00');
  assert.equal($('status').textContent, '장전 버튼을 눌러요');
  assert.equal($('flickTip').classList.contains('hidden'), true);
  socket.emit('game_state', gunState(0));
  assert.equal($('roundN').textContent, '00');
  assert.equal(sent('reload').length, 0);
  // If a link broke before a tap reached the host, the live count wins.
  socket.emit('game_state', gunState(12));
  tap('btnTrigger');
  socket.disconnect(); socket.connect(); join(true);
  socket.emit('game_state', gunState(12));
  assert.equal($('roundN').textContent, '11');
  socket.emit('game_state', gunState(12));
  assert.equal($('roundN').textContent, '12');
  assert.equal(sent('reload').length, 0);
});

test('AR: screen lock and page cache release the camera, held trigger, wake lock and audio once', async () => {
  const { $, start, socket, join, env, resources, tick, ap, hide, sent } = controller('lasertag');
  await start(); join();
  socket.emit('roster', duel); socket.emit('game_state', round);
  $('btnFire').dispatch('pointerdown');
  assert.equal(sent('fire').length, 1);
  await hide(true);
  await env.dispatch('pagehide', { persisted: true });
  assert.equal($('btnFire').classList.contains('press'), false);
  await env.dispatch('pageshow');
  await hide(false);
  ap.frame(tick(500));
  assert.equal(sent('fire').length, 1);
  assert.deepEqual(resources, ['lock', 'environment', 'sound', 'mute', 'pause-camera', 'unlock', 'resume', 'lock', 'environment']);
  socket.emit('room_closed');
  await env.dispatch('pagehide', { persisted: false });
  assert.deepEqual(resources.slice(-4), ['close', 'stop-camera', 'dispose', 'unlock']);
});

test('AR: switching away and back preserves a reload until another weapon actually fires', async () => {
  const { start, socket, join, env, tick, ap, tap, sent } = controller('lasertag');
  await start(); join();
  socket.emit('roster', duel); socket.emit('game_state', round);
  const { my, selectWeapon } = env.__ltPhone;
  tap('btnFire'); tap('btnReload');
  assert.equal(my.reloadW, 0);
  selectWeapon(1); selectWeapon(0);
  ap.frame(tick(600)); tap('btnFire');
  assert.equal(sent('fire').length, 1);
  assert.equal(my.reloadW, 0);
  assert.equal(ap.reload, (L.WEAPONS[0].reload - 600) / L.WEAPONS[0].reload);
  ap.frame(tick(800));
  assert.equal(ap.reload, 0);
  assert.equal(my.ammo[0], L.WEAPONS[0].mag);
  tap('btnFire'); tap('btnReload');
  selectWeapon(1);
  ap.frame(tick(600)); tap('btnFire');
  assert.equal(my.reloadW, -1);
  ap.frame(tick(1000));
  assert.equal(my.ammo[0], L.WEAPONS[0].mag - 1);
  assert.equal(sent('fire').length, 3);
});

test('AR: short landscape nameplates clear the scope, clock and touch controls', async () => {
  const { $, start, socket, join, env, tick, ap } = controller('lasertag');
  await start(); join();
  socket.emit('roster', duel); socket.emit('game_state', round);
  const track = { id: 5, slot: 2, box: { x: 144, y: -20, w: 370, h: 690 } };
  ap.tracks = [track];
  ap.aim = () => ({ track, slot: 2, zone: 'torso', size: 2 });
  env.innerWidth = 667;
  let reads = 0;
  $('clock').getBoundingClientRect = () => { reads++; return { bottom: 45 }; };
  $('weapons').getBoundingClientRect = () => ({ left: 44, right: 149, top: 100 });
  $('btnFire').getBoundingClientRect = () => ({ left: 547, right: 623 });
  $('btnReload').getBoundingClientRect = () => ({ left: 547, top: 77 });
  for (const height of [280, 320, 320]) {
    env.innerHeight = height;
    track.seen = tick(20);
    ap.frame(track.seen);
    const { x, y, w, h } = ap.labels.pop();
    assert.ok(x >= 149 && x + w < 547 && y > 45);
    assert.ok(x > 667 / 2 + 55 || y + h <= height / 2 - 55);
  }
  assert.equal(reads, 2);
});

test('Zombie: interrupts clear unfinished flicks, then an intentional flick reloads exactly once', async () => {
  const { $, env, start, socket, join, tick, hide, sent } = controller('gun');
  const pitch = beta => env.dispatch('deviceorientation', { alpha: 0, beta, gamma: 0, timeStamp: tick(60) });
  await start(); join();
  socket.emit('game_state', gunState(5));
  await pitch(0);
  for (const interrupt of [
    async () => { await hide(true); await hide(false); },
    () => { socket.disconnect(); socket.connect(); join(); },
    () => { socket.emit('display_status', { connected: false }); socket.emit('display_status', { connected: true }); },
    () => env.dispatch('blur')
  ]) {
    await pitch(0); await pitch(-50);
    await interrupt();
    await pitch(0);
    assert.equal(sent('reload').length, 0);
    assert.equal(sent('shoot').length, 0);
  }
  await pitch(-50); await pitch(0);
  assert.equal(sent('reload').length, 1);
  assert.equal($('btnReload').classList.contains('busy'), true);
});

test('Zombie: landscape recalibrates the active edge and evicts the previous touch', async () => {
  const { $, env, start, socket, join, sent } = controller('gun');
  await start(); join();
  socket.emit('game_state', gunState(3));
  const sensor = gamma => env.dispatch('deviceorientation', { alpha: 0, beta: 0, gamma });
  await sensor(0);
  $('btnTrigger').dispatch('pointerdown');
  for (const angle of [90, -90]) {
    env.screen.orientation.angle = angle;
    await env.screen.orientation.dispatch('change');
    assert.equal($('btnTrigger').classList.contains('on'), false);
    assert.equal(env.__gunPhone.basis, null);
    await sensor(-angle);
    assert.equal(env.__gunPhone.captureBasis(true), true);
    assert.equal(env.__gunPhone.basis.back, true);
  }
  assert.equal(sent('shoot').length, 1);
  assert.equal(sent('reload').length, 0);
});

test('AR: a late selfie cannot restart registration on the rear camera after reconnect', async () => {
  const { ap, env, start, socket, join, resources } = controller('lasertag');
  await start(); join();
  let grant;
  const original = ap.openCamera;
  ap.openCamera = face => face === 'user' ? new Promise(resolve => { grant = resolve; }) : original(face);
  ap.register = () => assert.fail('stale registration');
  const pending = env.__ltPhone.startCapture(true);
  socket.disconnect();
  socket.connect(); join();
  grant(); await pending;
  assert.equal(resources.filter(r => r === 'environment').length, 2);
  assert.equal(resources.filter(r => r === 'pause-camera').length, 1);
  assert.equal(env.__ltPhone.profile, null);
});

test('AR: denial releases wake lock, retry recovers sound, stalled camera cannot fire', async () => {
  const { $, ap, start, socket, join, tap, resources, sent, tick, timer } = controller('lasertag');
  const original = ap.openCamera;
  ap.openCamera = async () => { throw Object.assign(new Error('Denied'), { name: 'NotAllowedError' }); };
  await start();
  assert.equal(socket.connected, undefined);
  assert.ok(resources.includes('unlock') && resources.includes('mute'));
  ap.openCamera = original;
  await $('btnMsg').onclick(); join();
  socket.emit('roster', duel); socket.emit('game_state', round);
  ap.cameraStalled = true;
  timer(1000); tap('btnFire');
  assert.equal(sent('fire').length, 0);
  ap.cameraStalled = false;
  tap('btnFire');
  assert.equal(sent('fire').length, 1);
  assert.ok(resources.includes('sound'));
  socket.emit('fb', { k: 'st', hp: 100, kills: 0, reloadW: 0, reload: 1200 });
  ap.frame(tick(1050)); tap('btnFire');
  assert.equal(sent('fire').length, 1);
  ap.frame(tick(160)); tap('btnFire');
  assert.equal(sent('fire').length, 2);
});

test('Zombie host audio recovers from hardware denial, pauses once on lock and closes permanently', async () => {
  const log = [], document = target();
  const node = () => ({ threshold: {}, ratio: {}, gain: {}, frequency: {}, start: noop, connect: next => next });
  class AudioContext {
    constructor() {
      log.push('open');
      if (log.length === 1) throw new Error('Context quota');
    }
    sampleRate = 100;
    state = 'running';
    addEventListener = noop;
    createGain = node;
    createOscillator = node;
    createBiquadFilter = node;
    createBufferSource = node;
    createDynamicsCompressor = node;
    createBuffer() { return { getChannelData: () => new Float32Array(16) }; }
    async suspend() { this.state = 'suspended'; log.push('suspend'); }
    async resume() { this.state = 'running'; log.push('resume'); }
    async close() { this.state = 'closed'; log.push('close'); }
  }
  const env = {
    ...target(), AudioContext, document, setInterval: noop, clearInterval: noop,
    speaker: node, createSamples: () => ({ preload: noop, play: () => (log.push('sound'), true) })
  };
  env.window = env;
  const { audio, stopAudio, sfx } = vm.runInNewContext(source('gun/sfx.js') + '\n;({ audio, stopAudio, sfx })', env);
  assert.equal(audio(), null);
  await env.dispatch('pointerdown'); sfx.hit();
  document.hidden = true;
  await document.dispatch('visibilitychange');
  await env.dispatch('pagehide', { persisted: true }); sfx.hit();
  await env.dispatch('pageshow'); sfx.hit();
  document.hidden = false;
  await document.dispatch('visibilitychange'); sfx.hit();
  stopAudio();
  await env.dispatch('pointerdown'); sfx.hit();
  await env.dispatch('pagehide', { persisted: false });
  assert.deepEqual(log, ['open', 'open', 'sound', 'suspend', 'resume', 'sound', 'close']);
});
