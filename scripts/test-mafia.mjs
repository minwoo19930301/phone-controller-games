// 마피아 게임 규칙 시험: node --test scripts/test-mafia.mjs (균형·시간은 test-mafia-balance.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  roleCounts, assignRoles, resolveNight, mafiaTargets, tallyVotes, tallyVerdict, checkWin, finalWinner, botNightPick, botVotePick,
  stageSeconds, lastCall, nightKills, peaceFirstNight, slotColor, discussSeconds, koOrdinal, MIN_PLAYERS, MAX_PLAYERS, ROLES, ROLE_KO, ROLE_HINT
} from '../public/mafia/logic.mjs';

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const night = (o) => resolveNight({ roles: roles6, alive: all6, ...o });

test('4~20명 역할 수: 합이 인원, 마피아는 4분의 1~3분의 1 안팎, 특수 직업은 끌 수 있다', () => {
  assert.equal(MAX_PLAYERS, 20);
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
    for (const extras of [true, false]) {
      const c = roleCounts(n, extras);
      assert.equal(Object.values(c).reduce((a, b) => a + b, 0), n, `${n}명`);
      assert.ok(c.citizen >= 1, `${n}명`);
      assert.ok(c.mafia >= 1 && c.mafia / n >= 1 / 6 && c.mafia / n <= 1 / 3 + 0.001, `${n}명 마피아 ${c.mafia}`);
      if (!extras) assert.equal(c.soldier + c.reporter, 0);
    }
  }
  assert.equal(roleCounts(6).soldier, 0);
  assert.equal(roleCounts(7).soldier, 1);
  assert.equal(roleCounts(20).reporter, 1);
  for (const r of ROLES) assert.ok(ROLE_KO[r] && ROLE_HINT[r]);
});

test('역할 배분은 씨앗이 같으면 같고, 개수가 맞다', () => {
  const slots = Array.from({ length: 20 }, (_, i) => i + 1);
  assert.deepEqual(assignRoles(slots, seeded(5)), assignRoles(slots, seeded(5)));
  const roles = assignRoles(slots, seeded(5));
  const c = roleCounts(20);
  for (const r of ROLES) assert.equal(Object.values(roles).filter((x) => x === r).length, c[r]);
  assert.ok(Object.values(assignRoles(slots, seeded(9), false)).every((r) => !['soldier', 'reporter'].includes(r)));
});

test('자리 색은 20개가 모두 다르고 16진수', () => {
  const set = new Set();
  for (let s = 1; s <= 20; s++) { assert.match(slotColor(s), /^#[0-9a-f]{6}$/i); set.add(slotColor(s)); }
  assert.equal(set.size, 20);
});

test('자리 색은 검은 글자가 읽힐 만큼 밝다', () => {
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (let s = 1; s <= 20; s++) assert.ok((lum(slotColor(s)) + 0.05) / (lum('#0b0f17') + 0.05) >= 4.5, `${s}번 ${slotColor(s)}`);
});
test('토론 시간: 자동은 작은 판일수록 길고, 13명부터는 45초까지', () => {
  assert.deepEqual([discussSeconds('auto', 4), discussSeconds('auto', 12), discussSeconds('auto', 20)], [90, 60, 45]);
  assert.equal(discussSeconds('90', 20), 45);
  assert.equal(discussSeconds('30', 20), 30);
  assert.equal(discussSeconds('90', 8), 90);
});
test('한국어 순서말', () => {
  assert.equal(koOrdinal('1번째 밤이 되었습니다'), '첫 번째 밤이 되었습니다');
  assert.equal(koOrdinal('12번째 낮'), '12번째 낮');
});

const roles6 = { 1: 'mafia', 2: 'mafia', 3: 'doctor', 4: 'police', 5: 'citizen', 6: 'citizen' };
const all6 = [1, 2, 3, 4, 5, 6];

test('밤: 마피아가 고른 사람이 죽고, 의사가 지키면 산다', () => {
  assert.deepEqual(night({ mafiaVotes: { 1: 5, 2: 5 } }).killed, [5]);
  const r = night({ mafiaVotes: { 1: 5, 2: 5 }, doctorSaves: { 3: 5 } });
  assert.deepEqual([r.killed, r.saved], [[], [5]]);
  assert.deepEqual(night({ mafiaVotes: { 1: 5 }, doctorSaves: { 3: 6 } }).killed, [5]);
  assert.deepEqual(resolveNight({ alive: [1, 2, 4, 5, 6], roles: roles6, mafiaVotes: { 1: 5 }, doctorSaves: { 3: 5 } }).killed, [5]);
});
test('밤: 표가 갈리면 많은 쪽·동률은 무작위, 안 고르면 시민 중 무작위, 첫날 평화는 습격 없음', () => {
  const picks = new Set();
  for (let s = 1; s < 30; s++) picks.add(night({ mafiaVotes: { 1: 5, 2: 6 }, rand: seeded(s) }).killed[0]);
  assert.deepEqual([...picks].sort(), [5, 6]);
  for (let s = 1; s < 30; s++) {
    const [k] = night({ rand: seeded(s) }).killed;
    assert.ok(k && roles6[k] !== 'mafia');
  }
  assert.deepEqual(night({ mafiaVotes: { 1: 5 }, peace: true }).killed, []);
  assert.deepEqual(mafiaTargets({ 1: 2 }, all6, roles6, 1, () => 0.99).filter((t) => roles6[t] === 'mafia'), []);
});
test('큰 판은 밤에 두 명', () => {
  assert.equal(nightKills(12), 1);
  assert.equal(nightKills(13), 2);
  const slots = Array.from({ length: 16 }, (_, i) => i + 1);
  const roles = Object.fromEntries(slots.map((s) => [s, s <= 4 ? 'mafia' : 'citizen']));
  const r = resolveNight({ alive: slots, roles, mafiaVotes: { 1: 9, 2: 9, 3: 9, 4: 12 } });
  assert.deepEqual(r.killed.sort((a, b) => a - b), [9, 12]);
  assert.equal(resolveNight({ alive: slots, roles, mafiaVotes: { 1: 9 } }).killed.length, 2);
});
test('밤: 군인은 한 번 버티고, 두 번째는 죽는다', () => {
  const roles = { ...roles6, 5: 'soldier' };
  const a = resolveNight({ alive: all6, roles, mafiaVotes: { 1: 5 } });
  assert.deepEqual([a.killed, a.armored], [[], [5]]);
  assert.deepEqual(resolveNight({ alive: all6, roles, mafiaVotes: { 1: 5 }, armorUsed: true }).killed, [5]);
});
test('밤: 경찰 조사는 결과만, 경찰 둘은 각자, 자기·죽은 사람은 못 한다', () => {
  assert.deepEqual(night({ policeChecks: { 4: 2 } }).checks, [{ by: 4, target: 2, isMafia: true }]);
  assert.equal(night({ policeChecks: { 4: 5 } }).checks[0].isMafia, false);
  assert.deepEqual(night({ policeChecks: { 4: 4 } }).checks, []);
  assert.deepEqual(resolveNight({ alive: [1, 2, 3, 5, 6], roles: roles6, policeChecks: { 4: 2 } }).checks, []);
  const two = { ...roles6, 5: 'police' };
  assert.equal(resolveNight({ alive: all6, roles: two, policeChecks: { 4: 1, 5: 6 } }).checks.length, 2);
});
test('밤: 기자 특종은 두 번째 밤부터 한 번', () => {
  const roles = { ...roles6, 5: 'reporter' };
  const o = { alive: all6, roles, reporterPick: 1, mafiaVotes: { 1: 6 } };
  assert.equal(resolveNight({ ...o, day: 1 }).report, null);
  assert.deepEqual(resolveNight({ ...o, day: 2 }).report, { by: 5, target: 1, role: 'mafia' });
  assert.equal(resolveNight({ ...o, day: 3, reporterUsed: true }).report, null);
  assert.equal(resolveNight({ ...o, day: 2, reporterPick: 0 }).report, null);
});

test('투표: 최다 득표 한 명이 후보, 동률·기권 처리', () => {
  const b = tallyVotes({ 1: 5, 2: 5, 3: 6, 4: 5, 5: 0, 6: 0 }, all6);
  assert.deepEqual([b.candidate, b.max, b.skips], [5, 3, 2]);
  const c = tallyVotes({ 1: 5, 2: 6, 3: 5, 4: 6 }, all6);
  assert.deepEqual([c.tie, c.top, c.candidate], [true, [5, 6], null]);
  const t = tallyVotes({ 1: 1, 2: 9, 3: 5, 8: 5 }, [1, 2, 3, 5]);
  assert.deepEqual([t.counts[5], t.skips, t.candidate], [1, 2, 5]);
  assert.equal(tallyVotes({}, [1, 2]).candidate, null);
});
test('찬반: 찬성이 반대보다 많아야 처형, 후보 본인 표는 뺀다', () => {
  assert.equal(tallyVerdict({ 1: true, 2: false, 3: true, 5: false }, all6, 5).execute, true);
  assert.equal(tallyVerdict({ 1: true, 2: false }, all6, 5).execute, false);
  assert.equal(tallyVerdict({ 1: true, 5: false, 2: true, 3: false, 4: false }, all6, 5).execute, false);
});
test('승리 판정과 마지막 재판', () => {
  assert.equal(checkWin(all6, roles6), null);
  assert.equal(checkWin([3, 4, 5, 6], roles6), 'town');
  assert.equal(checkWin([1, 2, 5, 6], roles6), 'mafia');
  assert.equal(checkWin([1, 5], roles6), 'mafia');
  assert.equal(finalWinner(1, roles6), 'town');
  assert.equal(finalWinner(5, roles6), 'mafia');
  assert.equal(finalWinner(null, roles6), 'mafia');
});
test('시간표: 사람이 줄면 짧아지고, 마지막 재판 시각은 설정에 맞춘다', () => {
  assert.ok(stageSeconds('day', { alive: 4, discuss: 60 }) < stageSeconds('day', { alive: 20, discuss: 60 }));
  assert.ok(stageSeconds('night', { alive: 5 }) <= stageSeconds('night', { alive: 20 }));
  assert.ok(lastCall({ discuss: 90, defense: true }) < lastCall({ discuss: 30 }));
  assert.ok(lastCall({ discuss: 90, defense: true }) > 300);
  assert.equal(peaceFirstNight(4), false);
  assert.equal(peaceFirstNight(8), true);
});

test('봇은 규칙에 맞는 사람만 고른다', () => {
  for (let s = 1; s < 60; s++) {
    const rand = seeded(s);
    const ctx = { alive: all6, roles: roles6, mates: [2], lastSaved: 3 };
    const m = botNightPick('mafia', 1, ctx, rand);
    assert.ok(![1, 2].includes(m) && all6.includes(m));
    assert.notEqual(botNightPick('doctor', 3, ctx, rand), 3);
    assert.notEqual(botNightPick('police', 4, ctx, rand), 4);
    assert.notEqual(botNightPick('citizen', 5, ctx, rand), 5);
    assert.equal(botNightPick('reporter', 5, { ...ctx, day: 1 }, rand), 0);
    assert.equal(botNightPick('reporter', 5, { ...ctx, day: 3, reporterUsed: true }, rand), 0);
    const v = botVotePick('citizen', 5, { alive: all6, roles: roles6, known: {} }, rand);
    assert.ok(v === 0 || (v !== 5 && all6.includes(v)));
    const mv = botVotePick('mafia', 1, { alive: all6, roles: roles6, mates: [2] }, rand);
    assert.ok(mv === 0 || ![1, 2].includes(mv));
  }
  assert.equal(botVotePick('police', 4, { alive: all6, roles: roles6, known: { 2: 'mafia' } }, () => 0.5), 2);
});
