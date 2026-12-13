// 공통 모듈의 기본값·튜토리얼 상한 검사(DOM 없이).
// 브라우저용 ES 모듈이라 임시 폴더에 .js 를 복사해 "type":"module" 로 읽고, window·localStorage 는 흉내만 냅니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const src = new URL('../public/common/', import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pcg-common-'));
fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
for (const f of ['settings.js', 'tutorial.js', 'haptics.js', 'sound-output.js']) fs.copyFileSync(new URL(f, src), path.join(tmp, f));

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
function setUrl(search) {
  globalThis.window = { location: { search, pathname: '/play/x/' }, PCG: undefined, addEventListener() {}, removeEventListener() {} };
  globalThis.location = globalThis.window.location;
}
globalThis.document = { hidden: false, body: null, head: null, addEventListener() {}, removeEventListener() {} };
setUrl('');
const load = (name, q) => import(pathToFileURL(path.join(tmp, name)).href + '?' + q);

const S = await load('settings.js', 'a');
const mk = (n) => Array.from({ length: n }, (_, i) => ({ title: '단계 ' + (i + 1), body: '설명' }));

test('기본 난이도는 쉬움이고, 항목 기본값도 쉬움', () => {
  assert.equal(S.DEFAULT_DIFFICULTY, 'easy');
  assert.equal(S.fields.difficulty().default, 'easy');
  assert.equal(S.byDifficulty(undefined ?? S.DEFAULT_DIFFICULTY, { easy: 1, normal: 2, hard: 3 }), 1);
});

test('슬로우 모드는 켜짐이 기본인 보통 알약(질문 카드 아님)', () => {
  const f = S.fields.slow();
  assert.equal(f.type, 'pills');
  assert.equal(f.default, true);
  assert.equal(f.ask, undefined);
});

test('저장 버전을 올려서 예전에 기억된 보통은 이기지 않고, 새로 고른 값은 기억됨', () => {
  store.clear();
  store.set('pcg-settings-demo', JSON.stringify({ difficulty: 'normal' })); // 예전 저장 버전
  const a = S.createSettings({ game: 'demo', fields: [S.fields.difficulty(), S.fields.slow()], keys: false });
  assert.equal(a.difficulty(), 'easy');
  assert.equal(a.values.slow, true);
  assert.equal(a.unanswered().length, 0); // 슬로우가 준비를 막지 않음
  a.set('difficulty', 'normal');
  a.destroy();
  const b = S.createSettings({ game: 'demo', fields: [S.fields.difficulty(), S.fields.slow()], keys: false });
  assert.equal(b.difficulty(), 'normal'); // 바꾼 뒤에 고른 값은 그대로 기억
  b.destroy();
});

test('튜토리얼은 ?tut=1 이 아니면 저절로 시작하지 않음', async () => {
  setUrl('');
  const T0 = await load('tutorial.js', 'b');
  assert.equal(T0.createTutorial({ key: 'a', steps: mk(3) }).firstTime(), false);
  setUrl('?tut=1');
  const T1 = await load('tutorial.js', 'c');
  assert.equal(T1.createTutorial({ key: 'b', steps: mk(3) }).firstTime(), true);
  // 예전처럼 저장소가 비어 있어도(처음 하는 폰) 주소에 없으면 false
  setUrl('?tut=0');
  const T2 = await load('tutorial.js', 'd');
  assert.equal(T2.createTutorial({ key: 'c', steps: mk(3) }).firstTime(), false);
});

test('튜토리얼은 { full: true } 가 아니면 2단계까지만', async () => {
  setUrl('');
  const T = await load('tutorial.js', 'e');
  assert.equal(T.createTutorial({ key: 'd', steps: mk(5) }).steps.length, 2);
  assert.equal(T.createTutorial({ key: 'e', steps: mk(1) }).steps.length, 1);
  assert.equal(T.createTutorial({ key: 'f', steps: mk(5), full: true }).steps.length, 5);
});

test('공통 사전: 네 칸이 다 있고 {자리} 이름이 언어마다 같음', () => {
  const text = fs.readFileSync(new URL('i18n-common.js', src), 'utf8');
  const rows = [...text.matchAll(/^\s*\[(['"])((?:\\.|(?!\1).)*)\1, (['"])((?:\\.|(?!\3).)*)\3, (['"])((?:\\.|(?!\5).)*)\5, (['"])((?:\\.|(?!\7).)*)\7\],?\s*$/gm)];
  assert.ok(rows.length > 100, 'rows ' + rows.length);
  const ph = (x) => (x.match(/\{\w+\}/g) || []).sort().join();
  for (const m of rows) {
    const [ko, en, ja, zh] = [m[2], m[4], m[6], m[8]];
    assert.ok(en && ja && zh, ko);
    assert.equal(ph(en), ph(ko), 'en ' + ko);
    assert.equal(ph(ja), ph(ko), 'ja ' + ko);
    assert.equal(ph(zh), ph(ko), 'zh ' + ko);
  }
});

test('songTitle / songComposer: 한국어 페이지는 한국어 필드, 그 밖에는 영어 필드', async () => {
  const code = fs.readFileSync(new URL('music/songs.js', src), 'utf8');
  const M = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
  const song = { title: '엘리제를 위하여', en: 'Für Elise', composer: '베토벤', composerEn: 'Beethoven' };
  globalThis.PCG = undefined;
  assert.equal(M.songTitle(song), '엘리제를 위하여');
  for (const [lang, title, comp] of [['ko', '엘리제를 위하여', '베토벤'], ['en', 'Für Elise', 'Beethoven'], ['ja', 'Für Elise', 'Beethoven'], ['zh', 'Für Elise', 'Beethoven']]) {
    globalThis.PCG = { i18n: { lang: () => lang } };
    assert.equal(M.songTitle(song), title, lang);
    assert.equal(M.songComposer(song), comp, lang);
  }
  globalThis.PCG = { i18n: { lang: () => 'en' } };
  assert.equal(M.songTitle({ title: '제목' }), '제목'); // 영어 필드가 없으면 한국어로
  globalThis.PCG = undefined;
});

test('일반 사용자는 소리가 켜지고 무음 테스트 설정은 해당 탭에만 적용된다', async () => {
  setUrl('');
  const normal = await load('sound-output.js', 'normal');
  assert.equal(normal.soundEnabled(), true);
  const ctx = {createGain: () => ({gain:{value:1},connect(){}})};
  assert.equal(normal.speaker(ctx).gain.value, 1);
  setUrl('?room=ABC&mute=1');
  const bus = await load('sound-output.js', 'mute');
  const destination = {};
  const stages = [];
  const context = { destination, createGain() {
    return { gain: { value: 1 }, connect(sink) {
      stages.push(this.gain.value);
      assert.equal(sink, destination);
    } };
  } };
  assert.equal(bus.soundEnabled(), false);
  setUrl('');
  assert.equal(normal.soundEnabled(), true);
  assert.equal((await load('sound-output.js','another')).soundEnabled(),true);
  const output = bus.speaker(context);
  assert.equal(output.gain.value, 0);
  assert.equal(bus.speaker(context), output);
  assert.deepEqual(stages, [0]);
  const player = { muted: false, addEventListener(type, fn) { this.onChange = fn; } };
  bus.monitorElement(player);
  assert.equal(player.muted, true);
  player.muted = false;
  player.onChange();
  assert.equal(player.muted, true);
});

test('준비 중 소리 열기, 눌렀다 놓는 사이 재생 허용, 수동 음소거와 중단 복구', async t => {
  const saved = {window, document, location};
  t.after(() => Object.assign(globalThis, saved));
  setUrl('');
  globalThis.window = new EventTarget();
  let button, resumes = 0, notes = 0;
  const elem = () => Object.assign(new EventTarget(), {
    style:{}, dataset:{}, lang:'ko', append(){},
    hasAttribute(k){ return !!this[k]; }, toggleAttribute(k,v){ this[k]=v; },
    setAttribute(k,v){ this[k]=v; }, appendChild(node){ if (node.id === 'pcg-sound') button=node; }
  });
  globalThis.document = Object.assign(new EventTarget(), {
    readyState:'complete', hidden:false, head:elem(), body:elem(), documentElement:elem(), createElement:elem
  });
  const bus = await load('sound-output.js','ready');
  const ctx = Object.assign(new EventTarget(), {
    state:'suspended', currentTime:0, resume(){ resumes++; return Promise.resolve(); },
    createGain(){ return {gain:{setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}}; },
    createOscillator(){ return {frequency:{},connect(g){return g;},start(){notes++;},stop(){}}; }
  });
  const output = bus.speaker(ctx);
  const state = s => { ctx.state = s; ctx.dispatchEvent(new Event('statechange')); };
  const press = () => button.dispatchEvent(new Event('pointerdown'));
  const click = () => button.dispatchEvent(new Event('click'));
  assert.equal(button['data-locked'], true);
  window.dispatchEvent(new Event('pcg-room-audio'));
  assert.equal(resumes,1);
  press();
  state('running');
  click();
  assert.equal(button['aria-pressed'],'true');
  assert.equal(output.gain.value,1);
  assert.ok(notes > 0);
  press(); click();
  assert.equal(output.gain.value,0);
  state('interrupted');
  window.dispatchEvent(new Event('touchend'));
  window.dispatchEvent(new Event('pcg-room-audio'));
  assert.equal(resumes,1);
  press(); click();
  assert.equal(resumes,2);
  state('running');
  state('interrupted');
  window.dispatchEvent(new Event('touchend'));
  assert.equal(resumes,3);
  assert.equal(output.gain.value,1);
});

test('시작 효과음은 재생 허용 직후 한 번만 울리고 늦게 풀린 소리는 버린다', async () => {
  setUrl('');
  const {whenSoundReady} = await load('sound-output.js','intro');
  const ctx = Object.assign(new EventTarget(), {state:'suspended'});
  let n = 0;
  const signal = () => ctx.dispatchEvent(new Event('statechange'));
  whenSoundReady(ctx, () => n++);
  assert.equal(n,0);
  ctx.state='running'; signal(); signal();
  assert.equal(n,1);
  ctx.state='suspended';
  whenSoundReady(ctx, () => n++);
  await new Promise(resolve => setTimeout(resolve,320));
  ctx.state='running'; signal();
  assert.equal(n,1);
});

// 실제 기기, 카메라 및 오디오 출력 없이 브라우저에 요청하는 진동과 대체 효과를 기록합니다.
async function phone(t, search = '', ios = false) {
  setUrl(search);
  store.clear();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const previous = document;
  const calls = [], buttons = [], effects = [];
  const nav = {
    userAgent: 'Android', maxTouchPoints: 5, userActivation: { hasBeenActive: true },
    vibrate(p) { calls.push(p); return true; }
  };
  if (ios) { nav.userAgent = 'iPhone'; delete nav.vibrate; }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: nav });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
    globalThis.document = previous;
    store.clear();
    setUrl('');
  });
  function appendChild(el) {
    if (el.className === 'pcgh-vibration') buttons.push(el);
    (this.children ??= []).push(el);
    el.parentElement = this;
  }
  const box = { appendChild };
  globalThis.window = Object.assign(new EventTarget(), {
    location, AudioContext: class { constructor() { effects.push('audio'); } }
  });
  globalThis.document = Object.assign(new EventTarget(), {
    hidden: false, readyState: 'loading', head: box, body: box, documentElement: { lang: 'ko' },
    querySelectorAll: () => buttons,
    createElement(tag) {
      return Object.assign(new EventTarget(), {
        style: {}, tag, setAttribute(k, v) { this[k] = v; }, appendChild, remove() {},
        querySelector(s) { return this.children?.find(e => e.tag === s || '.' + e.className === s); },
        toggleAttribute(k,v) { if (v) this[k] = true; else delete this[k]; },
        ...(tag === 'input' && ios === 'switch' ? { switch: true } : {}),
        animate() { effects.push('flash'); },
        click() { if (tag === 'label') effects.push('ios'); this.dispatchEvent(new Event('click')); }
      });
    }
  });
  const { haptics } = await load('haptics.js', t.name);
  return { haptics, nav, calls, effects, box };
}

test('진동 스위치는 기기별로 저장되며 다른 설정과 무관하고 끄는 즉시 멈춤', async (t) => {
  const { haptics: h, calls, effects, box } = await phone(t, '?mute=1');
  assert.equal(h.mode, 'vibrate');
  const a = h.mountToggle(box), b = h.mountToggle(box);
  assert.equal(a.role, 'switch');
  assert.equal(a['aria-checked'], 'true');
  h.success();
  h.tick(); // 짧은 터치가 결과 진동을 끊으면 안 됩니다.
  a.click();
  assert.equal(b['aria-checked'], 'false');
  h.buzz(40);
  h.play('strong', 1, { remote: true });
  assert.deepEqual(calls, [[28, 50, 60], 0]);
  assert.equal((await load('haptics.js', 'reload')).haptics.enabled, false);
  assert.equal(h.config().sound, true);
  assert.equal(h.config().flash, true);
  assert.equal(h.torch.enabled, false);
  b.click();
  assert.equal(a['aria-checked'], 'true');
  assert.equal(calls.at(-1), 35);
  assert.deepEqual(effects, []);
});

test('내 자리의 진동만 받고 중복 확인을 거르며 페이지가 숨겨지면 멈춤', async (t) => {
  const { haptics: h, calls, nav, effects } = await phone(t);
  const socket = { on(k, fn) { this[k] = fn; }, off(k) { delete this[k]; } };
  const detach = h.listen(socket, { slot: () => 2 });
  socket.haptic({ slot: 1, kind: 'success' });
  h.hit(0.8);
  socket.haptic({ slot: 2, kind: 'strong', strength: 0.8 });
  socket.haptic({ slot: 2, kind: 'success' });
  assert.deepEqual(calls, [42, [28, 50, 60]]);
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  socket.haptic({ slot: 2, kind: 'fail' });
  h.success();
  assert.deepEqual(calls, [42, [28, 50, 60], 0]);
  document.hidden = false;
  h.buzz([25, 30, 40]);
  window.dispatchEvent(new Event('pagehide'));
  h.tick();
  window.dispatchEvent(new Event('pageshow'));
  h.buzz([60000]);
  nav.userActivation.hasBeenActive = false;
  h.hit();
  h.play('hit', 1, { noFlash: true });
  assert.deepEqual(calls.slice(3), [[25, 30, 40], 0]);
  assert.deepEqual(effects, ['flash']);
  detach();
  assert.equal(socket.haptic, undefined);
});

test('진동 전용 호출은 iPhone에서도 소리·화면 효과 없이 시도하며 일반 효과와 강제 모드는 유지', async (t) => {
  const { haptics: h, calls, effects } = await phone(t, '?haptics=ios');
  const quiet = { noTone: true, noFlash: true };
  h.buzz(35, quiet);
  assert.deepEqual(effects, ['ios']);
  h.setEnabled(false);
  h.play('strong', 1, quiet);
  h.hit(1, { silent: true });
  assert.deepEqual(effects, ['ios', 'flash']);
  h.setEnabled(true);
  h.config({ mode: 'visual' });
  h.buzz(35, quiet);
  h.play('hit', 1, quiet);
  h.config({ mode: 'off' });
  h.hit();
  assert.deepEqual(calls, []);
  assert.deepEqual(effects, ['ios', 'flash']);
});

test('진동 테스트는 실제 모터 작동을 단정하지 않고 거부와 재시도를 구분한다', async t => {
  const { haptics:h, nav, box, calls, effects } = await phone(t);
  const button = h.mountToggle(box);
  assert.equal(h.capability,'vibrate');
  assert.equal(button.parentElement.querySelector('.pcgh-test').textContent,'테스트');
  nav.userActivation.hasBeenActive = false;
  assert.equal(h.testVibration(),'blocked');
  assert.equal(button.textContent,'진동 제한');
  assert.deepEqual(calls,[]);
  nav.userActivation.hasBeenActive = true;
  const real = nav.vibrate;
  nav.vibrate = () => false;
  assert.equal(h.testVibration(),'blocked');
  nav.vibrate = () => { throw new Error('disabled'); };
  assert.equal(h.testVibration(),'blocked');
  nav.vibrate = real;
  assert.equal(h.testVibration(),'vibrate');
  assert.match(h.testMessage('vibrate'),/요청/);
  assert.equal(button.textContent,'진동');
  assert.deepEqual(calls,[[120,75,120]]);
  h.setEnabled(false);
  assert.equal(h.testVibration(),'off');
  assert.deepEqual(calls,[[120,75,120],0]);
  assert.deepEqual(effects,[]);
});

test('남은 진동보다 긴 새 피격 요청은 전달하고 거절된 터치는 서버 확인에서 재시도한다', async t => {
  const { haptics:h, nav, calls } = await phone(t);
  const muted = { noTone:true, noFlash:true };
  const real = nav.vibrate;
  nav.vibrate = () => false;
  h.hit(1,muted);
  nav.vibrate = real;
  h.play('hit',1,{ ...muted, remote:true });
  assert.deepEqual(calls,[50]);
  h.buzz(180,muted);
  assert.equal(h.buzz(12,muted),'busy');
  await new Promise(resolve => setTimeout(resolve,90));
  assert.equal(h.buzz(120,muted),'vibrate');
  assert.deepEqual(calls,[50,180,120]);
});

test('iPhone 스위치와 미지원 환경에는 자동 진동 켜짐이 표시되지 않는다', async t => {
  const { haptics:h, box, calls } = await phone(t,'','switch');
  assert.equal(h.capability,'switch');
  const native = h.mountToggle(box);
  assert.equal(native.tag,'label');
  assert.equal(native.querySelector('input').type,'checkbox');
  assert.equal(native['aria-checked'],undefined);
  assert.equal(h.testVibration(),'unsupported');
  h.config({ mode:'visual' });
  const fallback = h.mountToggle(box);
  assert.equal(fallback.textContent,'진동 미지원');
  assert.equal(fallback['aria-checked'],undefined);
  assert.deepEqual(calls,[]);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
