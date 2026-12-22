// AR 마피아 순수 로직: node --test scripts/test-mafia-ar.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDwell, createSpare, aimKind, nightCue, NIGHT_TEXT, cameraTrouble, gestureMayVote, GESTURE_WAIT_MS, HOLD_MS, GRACE_MS } from '../public/mafia/ar-logic.mjs';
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
test('숙여서 살리기: 세워 들었다가 숙여 버텨야 함', () => {
  const s = createSpare();
  const feed = (beta, from, ms) => { let fire = 0; for (let t = from; t <= from + ms; t += 100) fire += s.step(beta, t).fire ? 1 : 0; return fire; };
  assert.equal(feed(5, 0, 4000), 0); // 책상에 둔 폰
  assert.equal(feed(80, 5000, 500), 0);
  assert.equal(feed(10, 6000, 900), 0);
  assert.equal(feed(80, 7000, 200), 0);
  assert.equal(feed(10, 8000, 3000), 1);
  assert.equal(createSpare().step(null, 0).fire, false);
});
test('겨눠서 처형한 뒤 폰을 내려놓아도 살리기로 뒤집히지 않음', () => {
  let verdict;
  const d = createDwell(), s = createSpare();
  let t = 0;
  for (; t <= 2000; t += 50) { s.step(80, t); if (d.step(3, t).fire && gestureMayVote(verdict)) verdict = true; }
  assert.equal(verdict, true);
  let tilted = false;
  for (; t <= 6000; t += 50) if (s.step(10, t).fire) { tilted = true; if (gestureMayVote(verdict)) verdict = false; }
  assert.ok(tilted);
  assert.equal(verdict, true);
});
test('카메라가 안 되는 까닭(그 폰만 목록으로)', () => {
  assert.equal(cameraTrouble({ camera: 'ready', stalled: false }), '');
  for (const c of ['off', 'loading', 'denied', 'failed']) assert.ok(cameraTrouble({ camera: c }));
  assert.match(cameraTrouble({ camera: 'ready', stalled: true }), /멈췄/);
});
test('투표도 버티기는 첫 표만 정함: 기권 뒤 그대로 들고 있거나 폰을 내려도 표가 안 바뀜', () => {
  assert.equal(gestureMayVote(undefined, GESTURE_WAIT_MS - 1), false); // 토론 때부터 들고 있던 폰
  assert.equal(gestureMayVote(undefined, GESTURE_WAIT_MS), true);
  for (const v of [0, 3, true, false]) assert.equal(gestureMayVote(v, 9999), false);
  let vote, t = 0;
  const d = createDwell();
  const hold = (slot, ms) => { for (const end = t + ms; t < end; t += 50) { const r = d.step(gestureMayVote(vote, t) ? slot : null, t); if (r.fire) vote = r.slot; } };
  hold(3, GESTURE_WAIT_MS + 1000); assert.equal(vote, undefined);
  hold(3, 1000); assert.equal(vote, 3);
  hold(4, 5000); assert.equal(vote, 3);
  vote = 0; hold(3, 5000); assert.equal(vote, 0);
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

test('in the final verdict only aiming at the accused can lock a vote', async () => {
  const { aimKind } = await import('../public/mafia/ar-logic.mjs');
  const see = (slot) => aimKind({ slot, confidence: 1, why: 'ok' }, { selectable: [3], dead: [5] }).kind;
  assert.equal(see(3), 'sure');
  assert.equal(see(2), 'view'); // 이름만 보이고 표는 들어가지 않습니다
  assert.equal(see(5), 'dead');
});
