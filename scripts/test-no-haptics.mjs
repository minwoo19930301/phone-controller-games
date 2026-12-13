// node --test scripts/test-no-haptics.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const source = readFileSync(join(root, 'common/haptics.js'), 'utf8');

test('기존 효과 요청은 설정과 기종에 상관없이 기기·DOM·소리·소켓에 영향을 주지 않는다', async t => {
  const calls = [];
  const record = name => () => { calls.push(name); };
  const mock = (key, value) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  };
  mock('navigator', { userAgent: '', maxTouchPoints: 5, vibrate: record('vibration') });
  mock('document', { createElement: record('element'), addEventListener: record('document') });
  mock('window', { location: {}, AudioContext: record('sound'), addEventListener: record('window') });
  mock('localStorage', { getItem: () => 'on', setItem: record('storage') });
  const socket = { connected: true, on: record('on'), emit: record('emit'), off: record('off') };
  for (const mode of ['vibrate', 'ios', 'visual', 'off']) {
    navigator.userAgent = mode === 'ios' ? 'iPhone' : 'Android';
    window.location.search = '?haptics=' + mode;
    const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64') + '#' + mode;
    const { haptics: h, sendHaptic } = await import(url);
    assert.equal(h.isIOS, mode === 'ios', '사진 저장에 필요한 기종 구분은 유지한다');
    h.setEnabled(true);
    h.config({ mode, sound: true, flash: true });
    h.mountToggle({ appendChild: record('button') });
    assert.equal(h.mode, 'off');
    assert.equal(h.enabled, false);
    assert.equal(h.canVibrate, false);
    assert.equal(h.testVibration(), 'off');
    h.unlock();
    const stop = h.listen(socket);
    for (const method of ['tick', 'hit', 'shot', 'success', 'fail', 'flash']) h[method]();
    h.buzz([120, 60, 120]);
    h.play('strong', 1);
    sendHaptic(socket, 1, 'good');
    sendHaptic(socket, null, 'warn');
    stop();
  }
  assert.deepEqual(calls, []);
});

test('게임 코드에는 직접 진동 요청, iPhone 스위치, 진동 설정 또는 전달 경로가 없다', () => {
  const forbidden = [
    /\bvibrate\b|\bvibrationActuator\b|\bhapticActuators\b/,
    /<input\b[^>]*\bswitch\b|(?:set|toggle)Attribute\(['"]switch['"]|\.switch\s*=\s*true/,
    /(?:on|emit)\(\s*['"]haptic['"]|event:\s*['"]haptic['"]/,
    /haptics\.(?:mountToggle|testVibration|setEnabled|flash)\s*\(|pcgh-vibration|vibrationCheck|pcg-vibration/,
    /(?:진동|햅틱)\s*(?:테스트|켜기|끄기|설정)/
  ];
  function scan(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'vendor') scan(path);
      } else if (/\.(?:[cm]?js|html|css)$/.test(path)) {
        const body = readFileSync(path, 'utf8');
        for (const rule of forbidden) assert.ok(!rule.test(body), path + ' ' + rule);
      }
    }
  }
  scan(root);
  assert.doesNotMatch(readFileSync(new URL('../server.js', import.meta.url), 'utf8'), /['"]haptic['"]/);
});
