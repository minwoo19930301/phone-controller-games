// 마르코폴로 게임 단위 시험: node --test scripts/test-forehead.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORDS, CATEGORY_IDS, normalize, matchGuess, leaksSecret, dealWords, mulberry32, nextActive, isFinished, tallyVotes, rankPlayers,
  screenUp, createPoseTracker, createFlipDetector, makeTeams, relaySchedule, namesOf, botGuess
} from '../public/forehead/logic.mjs';

const E = (word, ...syn) => ({ id: 'x:' + word, word, syn });

test('낱말이 300개 이상이고 분류가 6개이며 정리한 이름이 하나도 겹치지 않는다', () => {
  assert.ok(WORDS.length >= 300);
  assert.equal(CATEGORY_IDS.length, 6);
  const seen = new Map();
  for (const w of WORDS) for (const n of namesOf(w)) {
    assert.ok(!seen.has(n), `${w.word} 의 ${n} 이 ${seen.get(n)} 와 겹침`);
    seen.set(n, w.word);
  }
  assert.ok(WORDS.filter((w) => w.syn.length).length >= 80, '비슷한 말이 있는 낱말이 충분해야 함');
});

test('서로 다른 낱말끼리는 정답으로 인정되지 않는다(과한 말끝 처리·오타 허용 방지)', () => {
  const bad = [];
  for (const a of WORDS) for (const b of WORDS) {
    if (a === b) continue;
    for (const form of [b.word, b.word + '야', b.word + '이야', b.word + '입니다', b.word + '인가요?', '나는 ' + b.word + '이지']) {
      if (matchGuess(a, form)) bad.push(`${a.word} <- ${form}`);
    }
  }
  assert.deepEqual(bad.slice(0, 10), []);
});

test('자기 낱말과 비슷한 말은 맞고 말끝·앞말·공백·대소문자는 무시한다', () => {
  assert.ok(matchGuess(E('호랑이', '범'), '호랑이야'));
  assert.ok(matchGuess(E('호랑이', '범'), '호랑이'));
  assert.ok(matchGuess(E('호랑이', '범'), '  범! '));
  assert.ok(matchGuess(E('호랑이', '범'), '나는 호랑이입니다'));
  assert.ok(matchGuess(E('가수'), '가수예요'));
  assert.ok(matchGuess(E('의사', '닥터'), '의사인가요'));
  assert.ok(matchGuess(E('의사', '닥터'), '의사인가요?'));
  assert.ok(matchGuess(E('스마트폰', '핸드폰'), '핸드폰이야'));
  assert.ok(matchGuess(E('디제이', 'DJ'), 'dj'));
  assert.ok(matchGuess(E('고양이', '냥이'), '고양이 맞지'));
  assert.ok(!matchGuess(E('호랑이', '범'), '사자'));
  assert.ok(!matchGuess(E('호랑이', '범'), ''));
  assert.ok(!matchGuess(E('호랑이', '범'), '호랑'));
});

test('긴 낱말은 한 글자 오타(음성 인식)를 봐주고 짧은 낱말은 안 봐준다', () => {
  assert.ok(matchGuess(E('잠자는숲속의공주'), '잠자는 숲속에 공주'));
  assert.ok(matchGuess(E('아쿠아리움'), '아쿠아리옴'));
  assert.ok(!matchGuess(E('사자'), '사과'));
  assert.ok(!matchGuess(E('우산'), '우선'));
});

test('남의 낱말이 채팅에 들어 있으면 새는 글로 본다', () => {
  assert.ok(leaksSecret('너 혹시 호랑이 아니야?', [E('호랑이', '범')]));
  assert.ok(!leaksSecret('너는 동물이야?', [E('호랑이', '범')]));
  assert.ok(!leaksSecret('소', [E('소')]), '한 글자는 보지 않음');
});

test('낱말 나눠주기: 겹치지 않고 분류를 지키고 시드가 같으면 같다', () => {
  const rng = mulberry32(7);
  const d = dealWords(10, ['food'], rng);
  assert.equal(d.length, 10);
  assert.equal(new Set(d.map((w) => w.id)).size, 10);
  assert.ok(d.every((w) => w.cat === 'food'));
  const a = dealWords(10, [], mulberry32(3)).map((w) => w.id);
  const b = dealWords(10, [], mulberry32(3)).map((w) => w.id);
  assert.deepEqual(a, b);
  for (let i = 0; i < 40; i++) {
    const x = dealWords(10, [], mulberry32(100 + i));
    const names = x.flatMap(namesOf);
    assert.equal(new Set(names).size, names.length);
  }
  const used = new Set(d.map((w) => w.id));
  const next = dealWords(5, ['food'], mulberry32(9), used);
  assert.ok(next.every((w) => !used.has(w.id)));
});

test('차례: 맞힌 사람은 건너뛰고 한 바퀴 돌면 wrapped', () => {
  const order = [1, 2, 3, 4];
  const solved = new Set([3]);
  assert.deepEqual(nextActive(order, solved, null), { slot: 1, wrapped: false });
  assert.deepEqual(nextActive(order, solved, 2), { slot: 4, wrapped: false });
  assert.deepEqual(nextActive(order, solved, 4), { slot: 1, wrapped: true });
  assert.equal(nextActive(order, new Set([1, 2, 3, 4]), 1), null);
  assert.equal(nextActive([], new Set(), null), null);
});

test('끝 조건: 한 명만 남거나 라운드를 넘기거나 시간 초과', () => {
  const order = [1, 2, 3];
  assert.equal(isFinished({ order, solved: new Set([1]), round: 1, maxRounds: 5 }).over, false);
  assert.equal(isFinished({ order, solved: new Set([1, 2]), round: 1, maxRounds: 5 }).why, 'last');
  assert.equal(isFinished({ order, solved: new Set(), round: 6, maxRounds: 5 }).why, 'rounds');
  assert.equal(isFinished({ order, solved: new Set(), round: 2, maxRounds: 5, timeUp: true }).why, 'time');
  assert.equal(isFinished({ order: [1], solved: new Set(), round: 1, maxRounds: 5 }).over, false);
});

test('투표 집계: 과반, 동률은 애매', () => {
  assert.equal(tallyVotes({ 1: 'yes', 2: 'yes', 3: 'no' }).verdict, 'yes');
  assert.equal(tallyVotes({ 1: 'no', 2: 'no', 3: 'maybe' }).verdict, 'no');
  assert.equal(tallyVotes({ 1: 'yes', 2: 'no' }).verdict, 'maybe');
  assert.equal(tallyVotes({}).total, 0);
  const t = tallyVotes({ 1: 'yes', 2: 'bogus', 3: 'maybe' });
  assert.equal(t.total, 2);
});

test('순위: 맞힌 순서대로, 못 맞힌 사람은 공동 꼴찌', () => {
  const r = rankPlayers([{ slot: 1, solvedAt: 2, wrong: 0 }, { slot: 2, solvedAt: null, wrong: 3 }, { slot: 3, solvedAt: 1, wrong: 1 }, { slot: 4, solvedAt: null, wrong: 1 }]);
  assert.deepEqual(r.map((p) => [p.slot, p.rank]), [[3, 1], [1, 2], [4, 3], [2, 3]]);
});

test('기울기: 눕혀 내려다보면 1, 세우면 0, 바닥을 보면 -1', () => {
  assert.ok(Math.abs(screenUp(0, 0) - 1) < 1e-9);
  assert.ok(Math.abs(screenUp(90, 0)) < 1e-9);
  assert.ok(Math.abs(screenUp(180, 0) + 1) < 1e-9);
  assert.ok(Math.abs(screenUp(0, 90)) < 1e-9);
});

test('이마 자세: 0.7초 가만히 있어야 보이고 내려다보면 바로 가려진다', () => {
  const p = createPoseTracker();
  assert.equal(p.pose, 'reading');
  assert.equal(p.update(0.0, 0), 'reading');
  assert.equal(p.update(0.0, 500), 'reading');
  assert.equal(p.update(0.0, 750), 'forehead');
  assert.equal(p.update(0.3, 800), 'forehead', '히스테리시스 안쪽은 유지');
  assert.equal(p.update(0.5, 820), 'reading', '위를 보면 바로 숨김');
  assert.equal(p.update(0.0, 830), 'reading');
  // 지나가기만 한 자세는 안 켜짐
  const q = createPoseTracker();
  q.update(0.0, 0); q.update(0.9, 300); q.update(0.0, 400);
  assert.equal(q.update(0.0, 900), 'reading');
  assert.equal(q.update(NaN, 5000), 'reading');
});

test('뒤집기: 숙이면 정답, 젖히면 패스, 세웠다 와야 다음', () => {
  const f = createFlipDetector();
  assert.equal(f.update(0), null);
  assert.equal(f.update(-0.8), 'correct');
  assert.equal(f.update(-0.9), null);
  assert.equal(f.update(-0.5), null);
  assert.equal(f.update(0.1), null);
  assert.equal(f.update(0.8), 'pass');
  assert.equal(f.update(0.9), null);
});

test('빨리 맞히기 일정: 두 팀이 번갈아, 큰 팀 인원수 x 바퀴', () => {
  assert.deepEqual(makeTeams([3, 1, 2, 4, 5]), [[1, 3, 5], [2, 4]]);
  const { turns } = relaySchedule([1, 2, 3, 4, 5], 1);
  assert.equal(turns.length, 6);
  assert.deepEqual(turns.slice(0, 4).map((t) => t.slot), [1, 2, 3, 4]);
  assert.deepEqual(turns.map((t) => t.team), [0, 1, 0, 1, 0, 1]);
  assert.equal(relaySchedule([1], 2).turns.length, 2);
  assert.equal(relaySchedule([1, 2], 3).turns.length, 6);
});

test('봇은 낱말을 결국 맞힌다', () => {
  const rng = mulberry32(5);
  const e = WORDS[10];
  let hit = false;
  for (let r = 1; r <= 8 && !hit; r++) hit = matchGuess(e, botGuess(e, rng, r));
  assert.ok(hit);
  assert.equal(normalize(' A-b c '), 'abc');
});
