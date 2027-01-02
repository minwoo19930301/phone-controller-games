// Browser camera lifetime, including late permission replies and torch probes.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
const source = readFileSync(new URL('../public/common/torch.js', import.meta.url), 'utf8')
  .replace(/^import .*;$/m, '').replace('export const torch', 'const torch = window.torch');
const flush = () => new Promise(resolve => setImmediate(resolve));
const denied = () => Object.assign(new Error('Denied'), { name: 'NotAllowedError' });
function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}
function stream(caps = { torch: true }) {
  const track = {
    writes: [], stopped: 0, readyState: 'live',
    getCapabilities: () => caps,
    applyConstraints({ advanced }) { this.writes.push(advanced[0].torch); return Promise.resolve(); },
    stop() { this.stopped++; this.readyState = 'ended'; }
  };
  return { track, getTracks: () => [track], getVideoTracks: () => [track] };
}
function setup(pref = null) {
  const requests = [], timers = new Map(), permission = deferred();
  const listeners = new EventEmitter();
  let id = 0;
  const element = () => ({
    classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, appendChild() {},
    querySelector: element, addEventListener: listeners.on.bind(listeners)
  });
  const window = { ...element(), isSecureContext: true, location: { search: '' } };
  const document = { ...element(), createElement: element, head: element(), hidden: false };
  const navigator = {
    maxTouchPoints: 5, permissions: { query: () => permission.promise },
    mediaDevices: { getUserMedia() {
      const req = deferred();
      requests.push(req);
      return req.promise;
    } }
  };
  vm.runInNewContext(source, {
    window, document, navigator, haptics: {}, URLSearchParams,
    localStorage: { getItem: () => pref, setItem: (_, value) => { pref = value; } },
    setTimeout(fn) { timers.set(++id, fn); return id; }, clearTimeout(i) { timers.delete(i); }
  });
  function hide(value) { document.hidden = value; listeners.emit('visibilitychange'); }
  async function advance() {
    const run = [...timers.values()]; timers.clear();
    for (const fn of run) fn();
    await flush();
  }
  return { torch: window.torch, hide, advance, permission, requests, pref: () => pref, emit: listeners.emit.bind(listeners) };
}

test('Screen lock invalidates pending camera approval even after waking up', async () => {
  const { torch, requests, hide, pref } = setup();
  const pending = torch.enable(), late = stream();
  hide(true); hide(false);
  requests[0].resolve(late);
  assert.equal(await pending, false);
  assert.equal(late.track.stopped, 1);
  assert.equal(torch.enabled, false);
  assert.equal(pref(), null);
});

test('Releasing a room stops probes immediately and ignores late permission restores', async () => {
  const { torch, requests, permission, pref, advance } = setup('on');
  torch.mountToggle();
  torch.release();
  permission.resolve({ state: 'granted' });
  await flush();
  assert.equal(requests.length, 0);
  const pending = torch.enable(), probing = stream({});
  requests[0].resolve(probing);
  await flush();
  torch.release();
  assert.equal(probing.track.stopped, 1);
  await advance();
  assert.equal(await pending, false);
  assert.equal(probing.track.writes.includes(true), false);
  assert.equal(pref(), 'on');
});

test('A stale denial or hardware fallback cannot close the next session or change its preferences', async () => {
  for (const error of [denied(), new Error('constraints')]) {
    const { torch, requests, pref } = setup();
    const stale = torch.enable();
    torch.release();
    const current = torch.enable(), ready = stream();
    requests[1].resolve(ready);
    assert.equal(await current, true);
    requests[0].reject(error);
    assert.equal(await stale, false);
    assert.equal(requests.length, 2);
    assert.equal(pref(), 'on');
    assert.equal(ready.track.stopped, 0);
    torch.disable();
    assert.equal(ready.track.stopped, 1);
    assert.equal(pref(), 'off');
  }
});

test('Duplicate requests share one permission prompt and a denial never retries automatically', async () => {
  const { torch, requests, pref } = setup();
  const a = torch.enable(), b = torch.enable();
  assert.equal(requests.length, 1);
  requests[0].reject(denied());
  assert.deepEqual(await Promise.all([a, b]), [false, false]);
  torch.pulse();
  assert.equal(requests.length, 1);
  assert.equal(pref(), 'off');
});

test('An opted-in flash releases on pagehide, reacquires once per wake and cannot outlive its room', async () => {
  const { torch, requests, emit, pref, advance } = setup();
  const a = stream(), b = stream(), c = stream();
  const pending = torch.enable();
  requests[0].resolve(a); assert.equal(await pending, true);
  torch.pulse();
  await flush();
  emit('pagehide', { persisted: true });
  assert.equal(a.track.stopped, 1);
  assert.equal(pref(), 'on');
  torch.pulse();
  assert.equal(requests.length, 1);
  emit('pageshow');
  torch.pulse(); torch.pulse();
  assert.equal(requests.length, 2);
  requests[1].resolve(b);
  await flush();
  torch.pulse();
  await flush(); await advance();
  assert.deepEqual(b.track.writes, [true, false]);
  torch.release();
  torch.pulse();
  assert.equal(requests.length, 3);
  torch.release();
  requests[2].resolve(c);
  await flush();
  assert.equal(b.track.stopped, 1);
  assert.equal(c.track.stopped, 1);
  assert.equal(pref(), 'on');
});
