// 그려서 맞혀요 단위 시험: node --test scripts/test-draw.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { judgeGuess, normalize, hintCells, hintStage, guessScore, drawerScore, rankScores, pickChoices, nextDrawer, everyoneGuessed, mulberry32, chosungOf, editDistance, planGame, turnSec, drawOrder, pickDrawer, GAME_CAP_SEC, MAX_TURNS } from '../public/draw/logic.mjs';
import { newDrawing, applyStroke, applyUndo, applyClear, resendMessages, botDrawing, COLORS } from '../public/draw/strokes.mjs';
import { WORDS, CATEGORIES, wordsOf } from '../public/draw/words.mjs';

test('제시어: 300개 이상, 중복 없음, 한글 낱말에 띄어쓰기 없음, 영어 있음', () => {
  assert.ok(WORDS.length >= 300, `낱말 ${WORDS.length}개`);
  assert.equal(new Set(WORDS.map((w) => w.ko)).size, WORDS.length);
  assert.equal(new Set(WORDS.map((w) => w.en)).size, WORDS.length, '영어 중복');
  for (const w of WORDS) {
    assert.ok(/^[가-힣]+$/.test(w.ko), w.ko);
    assert.ok(w.en && /^[A-Za-z][A-Za-z -]*$/.test(w.en), `${w.ko} ${w.en}`);
    assert.ok(w.ko.length <= 6, w.ko);
  }
  assert.ok(CATEGORIES.length >= 6);
  for (const c of CATEGORIES) assert.ok(wordsOf(c.id).length >= 25, c.id);
  assert.equal(wordsOf('all').length, WORDS.length);
  assert.equal(wordsOf('없는범주').length, WORDS.length);
});

test('정규화: 띄어쓰기·기호·대소문자 무시', () => {
  assert.equal(normalize(' 사 과! '), '사과'.replace(/\s/g, ''));
  assert.equal(normalize('Ice  Cream!', 'en'), 'icecream');
  assert.equal(normalize('Ice  Cream!', 'ko'), 'icecream');
});

test('정답 판정(한국어)', () => {
  assert.equal(judgeGuess('사과', '사과'), 'correct');
  assert.equal(judgeGuess(' 사 과 ', '사과'), 'correct');
  assert.equal(judgeGuess('사과요', '사과'), 'correct');
  assert.equal(judgeGuess('혹시 사과?', '사과'), 'correct');
  assert.equal(judgeGuess('소요', '소'), 'correct');
  assert.equal(judgeGuess('소방차', '소'), 'wrong', '한 글자 정답은 낱말 안에 든 것만으로 맞히지 않음');
  assert.equal(judgeGuess('바나나', '바나나'), 'correct');
  assert.equal(judgeGuess('바나다', '바나나'), 'close');
  assert.equal(judgeGuess('바나', '바나나'), 'close');
  assert.equal(judgeGuess('사괘', '사과'), 'close');
  assert.equal(judgeGuess('포도', '사과'), 'wrong');
  assert.equal(judgeGuess('', '사과'), 'wrong');
  assert.equal(judgeGuess('아', '사과'), 'wrong');
  assert.equal(judgeGuess('아이스크림 먹고 싶다 정말정말정말', '사과'), 'wrong');
});

test('정답 판정(영어)', () => {
  assert.equal(judgeGuess('Apple', 'apple', 'en'), 'correct');
  assert.equal(judgeGuess('apples', 'apple', 'en'), 'correct');
  assert.equal(judgeGuess('is it an apple?', 'apple', 'en'), 'correct');
  assert.equal(judgeGuess('ice cream', 'ice cream', 'en'), 'correct');
  assert.equal(judgeGuess('aple', 'apple', 'en'), 'close');
  assert.equal(judgeGuess('cat', 'car', 'en'), 'wrong', '짧은 낱말은 아깝다 안 함');
  assert.equal(judgeGuess('banana', 'apple', 'en'), 'wrong');
});

test('힌트: 처음엔 글자 수만, 이어서 초성, 한 글자씩 공개하되 통째로는 안 보여줌', () => {
  assert.equal(chosungOf('사'), 'ㅅ');
  assert.deepEqual(hintCells('아이스크림', 0), ['_', '_', '_', '_', '_']);
  assert.deepEqual(hintCells('아이스크림', 0.4), ['ㅇ', 'ㅇ', 'ㅅ', 'ㅋ', 'ㄹ']);
  const s2 = hintCells('아이스크림', 0.7);
  assert.equal(s2.filter((c, i) => c === [...'아이스크림'][i]).length, 1);
  const s3 = hintCells('아이스크림', 0.95);
  assert.equal(s3.filter((c, i) => c === [...'아이스크림'][i]).length, 2);
  assert.equal(hintCells('아이스크림', 0.7).join(''), hintCells('아이스크림', 0.7).join(''), '같은 낱말은 같은 순서');
  assert.deepEqual(hintCells('해', 0.99), ['ㅎ'], '한 글자 낱말은 초성까지만');
  assert.deepEqual(hintCells('hot dog', 0, 'en'), ['_', '_', '_', ' ', '_', '_', '_']);
  const e = hintCells('hot dog', 0.95, 'en');
  assert.equal(e[0], 'h');
  assert.ok(e.includes('_'));
  assert.equal(hintStage(0), 0); assert.equal(hintStage(0.5), 1); assert.equal(hintStage(0.7), 2); assert.equal(hintStage(0.9), 3);
  // 어떤 낱말도 끝까지 가도 통째로 드러나지 않는다
  for (const w of WORDS.slice(0, 80)) assert.notEqual(hintCells(w.ko, 1).join(''), w.ko);
});

test('점수: 일찍 맞힐수록 높고, 먼저 맞힐수록 덤, 그린 사람은 맞힌 사람마다', () => {
  const early = guessScore({ left: 80, total: 80, order: 0 });
  const late = guessScore({ left: 5, total: 80, order: 0 });
  assert.ok(early > late);
  assert.ok(guessScore({ left: 40, total: 80, order: 0 }) > guessScore({ left: 40, total: 80, order: 1 }));
  assert.ok(guessScore({ left: 40, total: 80, order: 1 }) > guessScore({ left: 40, total: 80, order: 4 }));
  assert.equal(guessScore({ left: -5, total: 80, order: 9 }), 100);
  assert.equal(guessScore({ left: 5, total: 0, order: 9 }), 100);
  assert.equal(drawerScore(400), 160);
  const d = [0, 1, 2].map((o) => drawerScore(guessScore({ left: 50, total: 80, order: o }))).reduce((a, b) => a + b, 0);
  assert.ok(d > 0);
});

test('순위: 동점은 같은 순위', () => {
  const r = rankScores({ 1: 300, 2: 500, 3: 300, 4: 0 });
  assert.deepEqual(r.map((e) => [e.slot, e.rank]), [[2, 1], [1, 2], [3, 2], [4, 4]]);
});

test('제시어 고르기: 후보 3개, 이미 쓴 낱말 피함, 다 쓰면 처음부터', () => {
  const rng = mulberry32(5);
  const used = new Set();
  const seen = new Set();
  for (let i = 0; i < 100; i++) {
    const c = pickChoices(WORDS, used, 3, rng);
    assert.equal(c.length, 3);
    assert.equal(new Set(c.map((w) => w.ko)).size, 3);
    for (const w of c) assert.ok(!used.has(w.ko) || false);
    used.add(c[0].ko); seen.add(c[0].ko);
  }
  const small = WORDS.slice(0, 4);
  const u2 = new Set(small.map((w) => w.ko));
  assert.equal(pickChoices(small, u2, 3, rng).length, 3, '다 쓰면 다시 채움');
  const again = pickChoices(WORDS, new Set(), 3, mulberry32(9)).map((w) => w.ko).join();
  assert.equal(again, pickChoices(WORDS, new Set(), 3, mulberry32(9)).map((w) => w.ko).join(), '씨앗이 같으면 같은 후보');
});

test('그리는 순서: 모두 한 번씩, 바퀴 수만큼, 늦게 들어온 사람도 끼움', () => {
  const drawn = {}; let last = 0; const order = [];
  for (;;) {
    const d = nextDrawer([1, 2, 3], drawn, last, 2);
    if (d == null) break;
    order.push(d); drawn[d] = (drawn[d] || 0) + 1; last = d;
  }
  assert.deepEqual(order, [1, 2, 3, 1, 2, 3]);
  const d2 = { 1: 1, 2: 1 }; // 3번이 늦게 들어옴
  assert.equal(nextDrawer([1, 2, 3], d2, 2, 1), 3);
  assert.equal(nextDrawer([1, 2], { 1: 1, 2: 1 }, 2, 1), null);
  assert.equal(nextDrawer([4, 9], {}, 0, 1), 4);
  assert.equal(nextDrawer([1, 2, 3], { 1: 1 }, 1, 2), 2);
});

test('모두 맞힘 판정', () => {
  assert.equal(everyoneGuessed([2, 3], new Set([2, 3])), true);
  assert.equal(everyoneGuessed([2, 3], new Set([2])), false);
  assert.equal(everyoneGuessed([], new Set()), false);
});

test('획 묶음: 순서대로·겹쳐 받아도 같은 그림, 다른 턴은 무시', () => {
  const dr = newDrawing(3);
  assert.equal(applyStroke(dr, { r: 3, i: 0, o: 0, c: 1, w: 2, e: 0, p: [10, 10, 20, 20] }), true);
  assert.equal(applyStroke(dr, { r: 3, i: 0, o: 2, p: [30], d: 0 }), true);
  assert.equal(dr.strokes[0].p.length, 4, '쌍이 아닌 좌표는 버림');
  assert.equal(applyStroke(dr, { r: 3, i: 0, o: 2, p: [30, 30, 40, 40], d: 1 }), true);
  assert.deepEqual(dr.strokes[0].p, [10, 10, 20, 20, 30, 30, 40, 40]);
  assert.equal(dr.strokes[0].d, 1);
  // 같은 묶음을 또 받아도 그대로
  applyStroke(dr, { r: 3, i: 0, o: 2, p: [30, 30, 40, 40], d: 1 });
  assert.equal(dr.strokes[0].p.length, 8);
  assert.equal(applyStroke(dr, { r: 2, i: 1, o: 0, p: [1, 1] }), false);
  assert.equal(applyStroke(dr, { r: 3, i: 5, o: 0, p: [1, 1] }), false, '중간 획이 비면 건너뜀');
  assert.equal(applyStroke(dr, { r: 3, i: 1, o: 4, p: [1, 1] }), false, '점이 비면 건너뜀');
  applyStroke(dr, { r: 3, i: 1, o: 0, c: 99, w: 9, e: 1, p: [-5, 2000] });
  assert.deepEqual(dr.strokes[1].p, [0, 1000]);
  assert.equal(dr.strokes[1].c, COLORS.length - 1);
  assert.equal(dr.strokes[1].e, 1);
  assert.equal(applyUndo(dr, { r: 3, n: 1 }), true);
  assert.equal(dr.strokes.length, 1);
  assert.equal(applyUndo(dr, { r: 4, n: 0 }), false);
  assert.equal(applyClear(dr, { r: 3 }), true);
  assert.equal(dr.strokes.length, 0);
});

test('다시 붙으면 전부 재전송: 새 화면이 같은 그림을 만든다', () => {
  const src = [{ c: 2, w: 1, e: 0, p: Array.from({ length: 1400 }, (_, i) => i % 1000), d: 1 }, { c: 0, w: 0, e: 1, p: [1, 2, 3, 4], d: 0 }, { c: 3, w: 2, e: 0, p: [9, 9], d: 1 }];
  const msgs = resendMessages(7, src);
  assert.ok(msgs.length >= 5);
  assert.ok(msgs.every((m) => m.d.p === undefined || m.d.p.length <= 600));
  const stale = newDrawing(7);
  stale.strokes.push({ c: 0, w: 0, e: 0, p: [5, 5], d: 0 }, { c: 0, w: 0, e: 0, p: [6, 6], d: 0 }, { c: 0, w: 0, e: 0, p: [7, 7], d: 0 }, { c: 0, w: 0, e: 0, p: [8, 8], d: 0 });
  for (const m of msgs) { if (m.ev === 'stroke') applyStroke(stale, m.d); else applyUndo(stale, m.d); }
  assert.equal(stale.strokes.length, 3, '남는 획 수를 맞춤');
  assert.deepEqual(stale.strokes[0].p, src[0].p);
  assert.deepEqual(stale.strokes[1].p, src[1].p);
  assert.equal(stale.strokes[1].e, 1);
  assert.equal(stale.strokes[0].d, 1);
});

test('봇 그림: 좌표가 판 안에 있고 획이 있음', () => {
  for (let seed = 1; seed < 30; seed++) {
    const strokes = botDrawing(mulberry32(seed));
    assert.ok(strokes.length >= 1);
    for (const s of strokes) for (const v of s.p) assert.ok(v >= 0 && v <= 1000, `${seed}:${v}`);
  }
});

test('편집 거리', () => {
  assert.equal(editDistance([...'kitten'], [...'sitting']), 3);
  assert.equal(editDistance([...'abc'], [...'abc']), 0);
  assert.equal(editDistance([...'a'], [...'abcd'], 1), 2);
});

import { createPractice } from '../public/draw/practice.mjs';
import { SKETCHES } from '../public/draw/sketches.mjs';

function solo(options) {
  const p = createPractice({ slot: 1, cat: 'all', lang: 'ko', seconds: 60, sketches: SKETCHES,
    rng: mulberry32(45), image: strokes => String(strokes.length), ...options });
  let now = 0;
  const state = () => p.snapshot(now);
  const send = (cmd, i) => p.action(p.slot, 'pick', { rev: state().rev, cmd, i }, now);
  return { p, state, send, advance(ms) { now += ms; return p.tick(now); } };
}

test('혼자 그리기: 세 장과 갤러리, 시간 만료, 재전송, 다른 폰과 이전 화면의 입력 차단', () => {
  const { p, state, send, advance } = solo();
  assert.equal(p.action(2, 'pick', { rev: 0, cmd: 'draw' }, 0), false);
  assert.equal(send('draw'), true);
  const first = state();
  assert.equal(first.step, 'pick');
  assert.equal(advance(65000), false);
  assert.equal(send('shuffle'), true);
  assert.equal(new Set(first.choices.concat(state().choices)).size, 6);
  assert.equal(send('choose', 4), false);
  for (let i = 0; i < 3; i++) {
    const word = state().choices[i];
    assert.equal(send('choose', i), true);
    const { rev } = state();
    assert.equal(state().word, word);
    const stroke = { rev, r: rev, i: 0, o: 0, p: [5, 10, 10, 10], d: 1 };
    assert.equal(p.action(2, 'stroke', stroke, 65000), false);
    assert.equal(p.action(1, 'stroke', stroke, 65000), 'paint');
    assert.equal(p.action(1, 'undo', { rev, r: rev, n: 0 }, 65000), 'paint');
    assert.equal(p.drawing.strokes.length, 0);
    assert.equal(p.action(1, 'stroke', stroke, 65000), 'paint');
    if (i === 2) {
      assert.equal(advance(59999), false);
      assert.equal(advance(1), true);
    } else assert.equal(send('done'), true);
    assert.equal(state().item.word, word);
    assert.equal(state().item.picture, '1');
    assert.equal(p.action(1, 'pick', { rev, cmd: 'next' }, 65000), false);
    assert.equal(send('next'), true);
  }
  assert.equal(state().step, 'album');
  assert.equal(state().items.length, 3);
  assert.equal(send('exit'), 'exit');
});

test('혼자 맞히기: 모든 범주에서 서로 다른 삽화 다섯 개와 보기 네 개, 정답만 득점', () => {
  assert.equal(Object.keys(SKETCHES).length, CATEGORIES.length * 5);
  for (const c of CATEGORIES) {
    const entries = wordsOf(c.id).filter(w => Object.hasOwn(SKETCHES, w.ko));
    assert.equal(entries.length, 5);
    const { state, send, advance } = solo({ slot: 0, cat: c.id, lang: 'en' });
    assert.equal(send('guess'), true);
    const seen = new Set();
    for (let i = 0; i < 5; i++) {
      const { sketch, choices } = state();
      const correct = choices.indexOf(entries.find(w => w.ko === sketch).en);
      assert.ok(correct >= 0);
      assert.equal(new Set(choices).size, 4);
      seen.add(sketch);
      assert.ok(SKETCHES[sketch].length);
      for (const stroke of SKETCHES[sketch]) {
        assert.equal(stroke.p.length % 2, 0);
        assert.ok(stroke.p.every(x => Number.isInteger(x) && x >= 0 && x <= 1000));
      }
      if (i === 0) assert.equal(advance(20000), true);
      else assert.equal(send('choose', i === 1 ? (correct + 1) % 4 : correct), true);
      assert.equal(send('choose', correct), false);
      assert.equal(state().item.correct, i >= 2);
      assert.equal(send('next'), true);
    }
    assert.equal(seen.size, 5);
    assert.equal(state().step, 'album');
    assert.equal(state().correct, 3);
    assert.equal(state().score, 3 * guessScore({ left: 20000, total: 20000 }));
    assert.equal(send('guess'), true);
    assert.equal(state().score, 0);
  }
});

test('한 판은 인원·설정과 상관없이 10분 안, 차례는 최대 10번', () => {
  for (let n = 2; n <= 20; n++) for (const rounds of [1, 2, 3]) for (const sec of [60, 80, 100]) {
    const p = planGame(n, rounds, sec);
    assert.ok(p.turns <= MAX_TURNS && p.turns * (p.pick + p.sec + 6) <= GAME_CAP_SEC, `${n} ${rounds} ${sec}`);
    assert.ok(p.sec >= 40, `${n} ${rounds} ${sec} ${p.sec}`);
  }
  assert.equal(planGame(20, 1, 80).sec, 45);
  assert.ok(turnSec(100, 6, 80) < 15); // 시간이 모자라면 판을 마침
});

test('못 그린 사람이 다음 판에 먼저, 판 중에 들어온 사람은 덜 그린 쪽이 먼저', () => {
  const slots = Array.from({ length: 20 }, (_, i) => i + 1);
  const first = drawOrder(slots, new Set(), mulberry32(1)).slice(0, 10);
  const waiting = new Set(slots.filter((s) => !first.includes(s)));
  const second = drawOrder(slots, waiting, mulberry32(2)).slice(0, 10);
  assert.deepEqual([...second].sort((a, b) => a - b), [...waiting].sort((a, b) => a - b));
  assert.equal(pickDrawer([1, 2, 3], { 1: 1, 2: 1 }, [1, 2], 2), 3);
});
