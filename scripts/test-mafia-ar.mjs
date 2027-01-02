// AR 마피아 순수 로직: node --test scripts/test-mafia-ar.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as logic from '../public/mafia/ar-logic.mjs';
import { createDwell, createLock, tapCounts, suspects, trialBeat, aimKind, nightCue, NIGHT_TEXT, cameraTrouble, HOLD_MS, GRACE_MS, LOCK_MS, KEEP_MS, FRESH_MS } from '../public/mafia/ar-logic.mjs';

const phone = (f) => fs.readFileSync(new URL(`../public/play/mafia/${f}`, import.meta.url), 'utf8');
import { ROLES, stageSeconds } from '../public/mafia/logic.mjs';

const run = (d, seq, step = 50) => {
  const fired = [];
  let t = 1000;
  for (const [target, ms] of seq) for (let i = 0; i < ms; i += step) { const r = d.step(target, t); if (r.fire) fired.push({ slot: r.slot, t }); t += step; }
  return fired;
};

test('1.5초 버티면 한 번만 확정', () => {
  const f = run(createDwell(), [[3, 4000]]);
  assert.equal(f.length, 1);
  assert.equal(f[0].slot, 3);
  assert.ok(f[0].t - 1000 >= HOLD_MS);
  assert.equal(run(createDwell(), [[3, HOLD_MS - 100], [null, 1000]]).length, 0);
});
test('다른 사람이 잡히면 처음부터, 짧은 끊김은 봐주고 긴 끊김은 처음부터', () => {
  assert.deepEqual(run(createDwell(), [[3, 1200], [4, 1200]]), []);
  assert.equal(run(createDwell(), [[3, 900], [null, GRACE_MS - 100], [3, 700]]).length, 1);
  assert.equal(run(createDwell(), [[3, 1200], [null, 600], [3, 1200]]).length, 0);
  assert.deepEqual(run(createDwell(), [[3, 1700], [4, 1700]]).map((x) => x.slot), [3, 4]);
});
test('화면이 멈췄던 시간은 버틴 것으로 치지 않음', () => {
  const d = createDwell();
  d.step(2, 1000);
  assert.equal(d.step(2, 9000).fire, false);
  // 느린 폰: 1초씩 끊겨도 이어서 채워지고, 실제로 그려진 시간이 1.5초가 되면 확정
  const slow = createDwell();
  let t = 1000, live = 0, fired = 0;
  for (let i = 0; i < 80 && !fired; i++) { const gap = i % 10 === 9 ? 1000 : 50; t += gap; if (gap === 50) live += 50; if (slow.step(2, t).fire) fired = live; }
  assert.ok(fired >= HOLD_MS - 100 && fired <= HOLD_MS + 200, String(fired));
});
test('겨눈 사람 분류: 확실·헷갈림·못 고름·죽음·모름', () => {
  const o = { selectable: [2, 3], dead: [5] };
  const k = (hit) => aimKind(hit, o).kind;
  assert.equal(k(null), 'none');
  assert.equal(k({ slot: 2, confidence: 1 }), 'sure');
  assert.equal(k({ slot: 2, confidence: 0.5 }), 'maybe');
  assert.equal(k({ slot: null, why: 'unsure' }), 'unsure');
  assert.equal(k({ slot: null, why: 'stranger' }), 'stranger');
  assert.equal(k({ slot: 5, confidence: 1 }), 'dead');
  assert.equal(k({ slot: 4, confidence: 1 }), 'view');
});
test('밤 순서는 시간으로만 정해지고 역할을 받지 않음', () => {
  assert.equal(nightCue.length, 2);
  const dur = stageSeconds('night', { alive: 8 });
  const seq = () => Array.from({ length: dur * 2 }, (_, i) => nightCue(i / 2, dur).name);
  const all = ROLES.map(() => seq());
  for (const s of all) assert.deepEqual(s, all[0]);
  assert.deepEqual([...new Set(all[0])], ['raise', 'sweep', 'lower']);
  for (const alive of [4, 20]) {
    const d = stageSeconds('night', { alive });
    assert.ok(all[0].filter((x) => x === 'sweep').length / 2 >= 10);
    assert.equal(nightCue(d - 0.1, d).name, 'lower');
  }
  for (const n of Object.keys(NIGHT_TEXT)) assert.ok(!/마피아|의사|경찰|기자|군인|시민/.test(NIGHT_TEXT[n].join(' ')));
});
test('밤 화면 코드는 꾹 눌러 보는 칸 밖에서 역할을 읽지 않음', () => {
  const src = fs.readFileSync(new URL('../public/play/mafia/ar.js', import.meta.url), 'utf8');
  const outside = src.replace(/function peekText\(\) \{[\s\S]*?\n  \}\n/, '');
  assert.ok(outside.length < src.length);
  assert.ok(!/you\.(role|mates|picks|checks)\b|api\.you\(\)\.(role|mates|picks|checks)/.test(outside));
  assert.ok(!/haptics|vibrate|Audio/.test(src), '밤에 소리·진동이 없어야 함');
});
test('큰 화면: 카메라 밤은 일찍 끝나지 않고 고른 수를 숨김', () => {
  const g = fs.readFileSync(new URL('../public/mafia/game.js', import.meta.url), 'utf8');
  assert.match(g, /if \(game\.ar && \['night', 'vote', 'verdict'\]\.includes\(game\.stage\)\) return false;/);
  assert.match(g, /game\.stage === 'night' && !game\.ar/);
  assert.match(g, /acted: game\.ar && game\.stage === 'night' \? 0/);
});
test('카메라가 안 되는 까닭(그 폰만 목록으로)', () => {
  assert.equal(cameraTrouble({ camera: 'ready', stalled: false }), '');
  for (const c of ['off', 'loading', 'denied', 'failed']) assert.ok(cameraTrouble({ camera: c }));
  assert.match(cameraTrouble({ camera: 'ready', stalled: true }), /멈췄/);
});
test('밤에 고른 사람 이름은 꾹 누를 때(와 누른 직후)만 보임', () => {
  const src = fs.readFileSync(new URL('../public/play/mafia/ar.js', import.meta.url), 'utf8');
  assert.match(src, /const shown = secret\(\) \? undefined : chosen;/);
  assert.match(src, /mode === 'night' && chosen !== undefined\) status = T\('골랐어요\. 꾹 누르면 누군지 보여요'\)/);
  const acts = src.match(/acts = btn\('me'.*/)[0];
  assert.ok(!/chosen/.test(acts));
});
test('다음 판에서는 카메라 투표가 다시 열림', () => {
  const src = fs.readFileSync(new URL('../public/play/mafia/ar.js', import.meta.url), 'utf8');
  assert.match(src, /if \(!playing \|\| !api\.arOn\(\)\) \{[^}]*closedKey = ''/);
});

test('심판에서는 지목된 사람만 확실로 봄', () => {
  const see = (slot) => aimKind({ slot, confidence: 1, why: 'ok' }, { selectable: [3], dead: [5] }).kind;
  assert.equal(see(3), 'sure');
  assert.equal(see(2), 'view');
  assert.equal(see(5), 'dead');
});

// ---------- 지목 단추 ----------
const sure = (slot, id = slot * 10) => ({ kind: 'sure', slot, id });
const feed = (l, k, from, ms, held) => { let r = null; for (let t = from; t <= from + ms; t += 33) r = l.step(k, t, held); return r; };
test('겨누고 있으면 이름이 굳고, 표는 스스로 들어가지 않음', () => {
  const l = createLock();
  assert.equal(feed(l, sure(3), 0, LOCK_MS - 100).lock, null);
  assert.equal(feed(l, sure(3), LOCK_MS - 100, 200).lock.slot, 3);
  assert.ok(!('fire' in feed(l, sure(3), LOCK_MS + 200, 9000)));
  const src = phone('ar.js');
  // pick(표)은 누름 처리 안에서만 부릅니다. 그리기 안에는 없습니다.
  const draw = src.slice(src.indexOf('function draw(now)'), src.indexOf('function update()'));
  assert.ok(draw.length > 1000 && !/\b(pick|point|judge|pickAimed)\(/.test(draw));
  assert.ok(!('createSpare' in logic) && !('gestureMayVote' in logic));
  assert.ok(!/deviceorientation/.test(src), '기울이기로 표가 들어가지 않음');
});
test('폰을 내려도 이름은 남고, 다른 사람을 겨누면 앞 이름 단추는 바로 사라짐', () => {
  const l = createLock();
  feed(l, sure(3), 0, 1000);
  assert.equal(feed(l, null, 1000, KEEP_MS - 500).lock.slot, 3);
  assert.equal(feed(l, null, 1000 + KEEP_MS - 500, 1000).lock, null);
  feed(l, sure(3), 20000, 1000);
  assert.equal(feed(l, sure(4), 21000, 160).lock, null);
  assert.equal(feed(l, sure(4), 21200, LOCK_MS).lock.slot, 4);
  // 같은 몸인데 이름만 잠깐 흐려진 것은 그대로
  assert.equal(feed(l, { kind: 'unsure', slot: null, id: 40 }, 22000, 1500).lock.slot, 4);
});
test('손가락이 단추 위에 있는 동안과 이름이 막 바뀐 순간에는 다른 사람에게 표가 가지 않음', () => {
  const l = createLock();
  feed(l, sure(3), 0, 1000);
  assert.equal(feed(l, sure(4), 1000, 1500, true).lock.slot, 3);
  assert.equal(tapCounts(1000, 1000 + FRESH_MS - 1), false);
  assert.equal(tapCounts(1000, 1000 + FRESH_MS), true);
});
test('헷갈리면 닮은 순서로 이름을 보여 주고, 모르는 옷이면 등록 안 한 사람이 먼저', () => {
  const roster = [{ slot: 2, d: 0.7 }, { slot: 3, d: 0.9 }, { slot: 4, d: 0.8 }], rank = (d, p) => p;
  assert.deepEqual(suspects(1, roster, [2, 3, 4, 5], 'maybe', rank), [3, 4]);
  assert.deepEqual(suspects(1, roster, [2, 3, 4, 5], 'unsure', rank), [3, 4, 2]);
  assert.deepEqual(suspects(1, roster, [2, 3, 4, 5], 'stranger', rank), [5, 3, 4]);
  assert.deepEqual(suspects(null, [], [2], 'stranger', rank), [2]);
});
test('헷갈리던 사람의 이름을 골라 주면 그 이름으로 굳음', () => {
  const l = createLock(), k = { kind: 'unsure', slot: null, id: 7 };
  assert.equal(feed(l, k, 0, 1000).lock.slot, null);
  l.name(4, 1000);
  assert.deepEqual([l.now.slot, l.now.kind], [4, 'sure']);
  assert.equal(feed(l, sure(4, 7), 1033, 800).lock.slot, 4);
});
test('심판 장면 순서', () => {
  assert.deepEqual(['tally', 'defense', 'verdict'].map((x) => trialBeat(x, 3, true)), ['on', 'bound', 'bound']);
  assert.equal(trialBeat('exec', 3, false), 'out');
  assert.equal(trialBeat('exec', 3, true), 'free');
  assert.equal(trialBeat('tally', null, true), null);
  assert.equal(trialBeat('night', 3, true), null);
});
test('밤 그림은 역할도, 누가 겨눠졌는지도 받지 않음', () => {
  for (const f of ['ar-view.js', 'ar-stage.js', 'ar-mask.js', 'ar-mask-worker.js']) assert.ok(!/\b(role|mates|checks|picks|mafia|police|doctor)\b\s*[=.(?:]/.test(phone(f).replace(/\/\/.*/g, '')), f);
  const stage = phone('ar-stage.js');
  assert.match(stage, /if \(night\) \{ s\.spot = s\.red = s\.ghost = s\.rise = s\.rope = s\.mark = 0;/);
  assert.match(stage, /if \(night\) return;/);
  assert.ok(stage.indexOf('masks.want') > stage.indexOf('if (night) {'));
  assert.match(phone('ar.js'), /const ghosts = night \? \[\]/);
});

// ---------- 움직이는 폰: 홱 돌린 뒤 ----------
const { createSettle, createNameClock, createSteady, looksLike } = logic;
test('폰을 홱 돌리면 앞사람 이름을 옆 사람에게 물려주지 않고, 새로 두 번 본 뒤에 믿음', () => {
  const s = createSettle(), old = ['a', 'b', 'c'], t = { id: 1, hist: old.slice() };
  for (let i = 0; i < 10; i++) s.step(1000 + i * 33, 0, 0, [t]);
  assert.equal(s.trusts(t), true, '가만히 겨눈 사람은 믿음');
  let moved = false;
  for (let i = 0; i < 6; i++) moved = s.step(1330 + i * 33, i * 0.12, 0, [t]) || moved;
  assert.equal(moved, true);
  for (let i = 0; i < 6; i++) s.step(1530 + i * 33, 0.6, 0, [t]);
  assert.equal(s.trusts(t), false, '돌린 뒤 아직 다시 못 봄');
  assert.deepEqual(s.again(t), []);
  t.hist = ['b', 'c', 'x']; s.step(1760, 0.6, 0, [t]);
  assert.deepEqual(s.again(t), ['x'], '돌린 뒤 본 옷만');
  assert.equal(s.trusts(t), false);
  t.hist = ['c', 'x', 'y']; s.step(1900, 0.6, 0, [t]);
  assert.equal(s.trusts(t), true);
  t.hist = ['x', 'y', 'z']; s.step(2000, 0.6, 0, [t]);
  assert.equal(s.again(t), null, '옛 값이 모두 밀려나면 추적의 이름을 그대로 씀');
});
test('천천히 훑는 것과 손떨림은 홱 돌린 것이 아님', () => {
  const s = createSettle(), t = { id: 1, hist: ['a', 'b'] };
  for (let i = 0; i < 60; i++) assert.equal(s.step(1000 + i * 33, i * 0.025 + (i % 2) * 0.02, 0, [t]), false);
  assert.equal(s.trusts(t), true);
  s.step(3100, 1.5, 0, [{ ...t, odd: 1 }]);
  assert.equal(s.trusts(t), false, '옷이 달라 보이면 바로 거둠');
});
test('단추 이름이 잠깐 끊겼다 같은 이름으로 돌아오면 누름을 버리지 않음', () => {
  const c = createNameClock();
  c.step('3', 1000);
  assert.equal(tapCounts(c.at, 1000 + FRESH_MS - 1), false);
  c.step('', 2000); c.step('3', 2300);
  assert.equal(tapCounts(c.at, 2310), true);
  c.step('4', 2400);
  assert.equal(tapCounts(c.at, 2500), false, '다른 이름이면 새로 셈');
  c.step('', 2600); c.step('4', 5000);
  assert.equal(tapCounts(c.at, 5010), false, '오래 사라졌던 이름도 새로 셈');
});
test('밧줄과 유령은 한 이름으로 이어서 불린 사람에게만', () => {
  const s = createSteady();
  for (let t = 0; t <= 400; t += 50) s.step(t, [[1, 3]]);
  assert.equal(s.is(1, 3, 500, 400), false);
  s.step(450, [[1, null]]); s.step(520, [[1, 3]]);
  assert.equal(s.is(1, 3, 500, 520), true, '잠깐 흐려진 것은 이어서');
  s.step(560, [[1, 4]]);
  assert.equal(s.is(1, 3, 0, 560), false);
  assert.equal(s.is(1, 4, 500, 600), false);
});
test('심판 장면의 짐작은 지목된 사람과 가장 닮았을 때만', () => {
  const r = (a, b) => 1 - Math.abs(a - b), roster = [{ slot: 1, d: 0.5 }, { slot: 2, d: 0.7 }, { slot: 3, d: null }];
  assert.equal(looksLike(0.52, roster, 1, r), true);
  assert.equal(looksLike(0.68, roster, 1, r), false, '다른 사람과 더 닮음');
  assert.equal(looksLike(0.1, roster, 1, r), false, '아무도 안 닮음');
  assert.equal(looksLike(0.5, roster, 3, r), false, '옷을 등록하지 않은 사람');
});
test('밤에 이름이 막 바뀐 순간의 누름은 한 번 더 물음(역할과 상관없이)', () => {
  const src = phone('ar.js'), i = src.indexOf('function pickAimed()'), body = src.slice(i, src.indexOf('\n  }', i));
  assert.ok(/tapCounts\(aimName\.at, now\)/.test(body));
  assert.ok(!/\brole\b|mates|checks/.test(body));
});
