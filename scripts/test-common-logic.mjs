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
for (const f of ['settings.js', 'tutorial.js', 'sound-output.js']) fs.copyFileSync(new URL(f, src), path.join(tmp, f));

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

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
