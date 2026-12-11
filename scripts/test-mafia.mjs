// 마피아 게임(마피아) 규칙 시험: node --test scripts/test-mafia.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { roleCounts, assignRoles, resolveNight, tallyVotes, tallyVerdict, checkWin, mafiaConsensus, botNightPick, botVotePick, MIN_PLAYERS, MAX_PLAYERS } from '../public/mafia/logic.mjs';

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('인원별 역할 수: 마피아 1/1/2/2/2/3/3, 의사·경찰 1명, 합이 인원', () => {
  const want = { 4: 1, 5: 1, 6: 2, 7: 2, 8: 2, 9: 3, 10: 3 };
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
    const c = roleCounts(n);
    assert.equal(c.mafia, want[n], `${n}명`);
    assert.equal(c.doctor, 1);
    assert.equal(c.police, 1);
    assert.equal(c.mafia + c.doctor + c.police + c.citizen, n);
    assert.ok(c.citizen >= 1);
    assert.ok(c.mafia * 2 < n, '시작부터 마피아가 이기는 판은 없다');
  }
});

test('역할 배분은 씨앗이 같으면 같고, 개수가 맞다', () => {
  const slots = [1, 2, 3, 4, 5, 6, 7];
  const a = assignRoles(slots, seeded(5));
  const b = assignRoles(slots, seeded(5));
  assert.deepEqual(a, b);
  const c = roleCounts(7);
  for (const r of Object.keys(c)) assert.equal(Object.values(a).filter((x) => x === r).length, c[r]);
  const seen = new Set();
  for (let s = 1; s < 40; s++) seen.add(JSON.stringify(assignRoles(slots, seeded(s))));
  assert.ok(seen.size > 10, '씨앗마다 달라진다');
});

const roles6 = { 1: 'mafia', 2: 'mafia', 3: 'doctor', 4: 'police', 5: 'citizen', 6: 'citizen' };
const all6 = [1, 2, 3, 4, 5, 6];

test('밤: 마피아가 고른 사람이 죽는다', () => {
  const r = resolveNight({ alive: all6, roles: roles6, mafiaVotes: { 1: 5, 2: 5 } });
  assert.equal(r.killed, 5);
  assert.equal(r.saved, false);
});
test('밤: 의사가 같은 사람을 살리면 아무도 안 죽는다', () => {
  const r = resolveNight({ alive: all6, roles: roles6, mafiaVotes: { 1: 5, 2: 5 }, doctorSave: 5 });
  assert.equal(r.killed, null);
  assert.equal(r.saved, true);
  assert.equal(r.target, 5);
});
test('밤: 의사가 다른 사람을 살리면 소용없고, 죽은 의사는 못 살린다', () => {
  assert.equal(resolveNight({ alive: all6, roles: roles6, mafiaVotes: { 1: 5 }, doctorSave: 6 }).killed, 5);
  const alive = [1, 2, 4, 5, 6];
  assert.equal(resolveNight({ alive, roles: roles6, mafiaVotes: { 1: 5 }, doctorSave: 5 }).killed, 5);
});
test('밤: 마피아 표가 갈리면 무작위, 표가 없으면 아무도 안 죽는다', () => {
  const picks = new Set();
  for (let s = 1; s < 30; s++) picks.add(resolveNight({ alive: all6, roles: roles6, mafiaVotes: { 1: 5, 2: 6 }, rand: seeded(s) }).killed);
  assert.deepEqual([...picks].sort(), [5, 6]);
  assert.equal(resolveNight({ alive: all6, roles: roles6, mafiaVotes: {} }).killed, null);
  assert.equal(mafiaConsensus({ 1: 5, 2: 5, 7: 6 }, [1, 2], all6), 5);
});
test('밤: 죽은 마피아의 표와 죽은 사람 표적은 세지 않는다', () => {
  assert.equal(resolveNight({ alive: [2, 3, 4, 5, 6], roles: roles6, mafiaVotes: { 1: 5, 2: 6 } }).killed, 6);
  assert.equal(resolveNight({ alive: [1, 2, 3, 4, 6], roles: roles6, mafiaVotes: { 1: 5, 2: 5 } }).killed, null);
});
test('밤: 경찰 조사는 결과만 돌려주고 자기 자신·죽은 사람은 조사 못 한다', () => {
  const r = resolveNight({ alive: all6, roles: roles6, policeCheck: 2 });
  assert.deepEqual(r.check, { by: 4, target: 2, isMafia: true });
  assert.equal(resolveNight({ alive: all6, roles: roles6, policeCheck: 5 }).check.isMafia, false);
  assert.equal(resolveNight({ alive: all6, roles: roles6, policeCheck: 4 }).check, null);
  assert.equal(resolveNight({ alive: [1, 2, 3, 5, 6], roles: roles6, policeCheck: 2 }).check, null);
});

test('투표: 최다 득표 한 명이 후보, 동률이면 후보 없음', () => {
  const a = tallyVotes({ 1: 5, 2: 5, 3: 6, 4: 0 }, [1, 2, 3, 4]);
  assert.equal(a.candidate, null);
  const b = tallyVotes({ 1: 5, 2: 5, 3: 6, 4: 5, 5: 0, 6: 0 }, all6);
  assert.equal(b.candidate, 5);
  assert.equal(b.max, 3);
  assert.equal(b.skips, 2);
  const c = tallyVotes({ 1: 5, 2: 6, 3: 5, 4: 6 }, [1, 2, 3, 4, 5, 6]);
  assert.equal(c.tie, true);
  assert.deepEqual(c.top, [5, 6]);
  assert.equal(c.candidate, null);
});
test('투표: 죽은 사람 표, 자기에게 던진 표, 죽은 표적은 기권으로 센다', () => {
  const t = tallyVotes({ 1: 1, 2: 9, 3: 5, 8: 5 }, [1, 2, 3, 5]);
  assert.equal(t.counts[5], 1);
  assert.equal(t.skips, 2);
  assert.equal(t.candidate, 5);
  assert.equal(tallyVotes({}, [1, 2]).candidate, null);
});
test('찬반: 찬성이 반대보다 많아야 처형, 후보 본인 표는 뺀다', () => {
  assert.equal(tallyVerdict({ 1: true, 2: false, 3: true, 5: false }, all6, 5).execute, true);
  assert.equal(tallyVerdict({ 1: true, 2: false }, all6, 5).execute, false);
  assert.equal(tallyVerdict({ 1: true, 5: false, 2: true, 3: false, 4: false }, all6, 5).execute, false);
});

test('승리: 마피아 전멸이면 시민, 마피아가 나머지 이상이면 마피아', () => {
  assert.equal(checkWin(all6, roles6), null);
  assert.equal(checkWin([3, 4, 5, 6], roles6), 'town');
  assert.equal(checkWin([1, 2, 5, 6], roles6), 'mafia');
  assert.equal(checkWin([1, 5, 6], roles6), null);
  assert.equal(checkWin([1, 5], roles6), 'mafia');
});

test('봇은 규칙에 맞는 사람만 고른다', () => {
  for (let s = 1; s < 60; s++) {
    const rand = seeded(s);
    const ctx = { alive: all6, roles: roles6, mates: [2], lastSaved: 3 };
    const m = botNightPick('mafia', 1, ctx, rand);
    assert.ok(![1, 2].includes(m) && all6.includes(m));
    assert.notEqual(botNightPick('doctor', 3, ctx, rand), 3);
    assert.notEqual(botNightPick('police', 4, ctx, rand), 4);
    assert.equal(botNightPick('citizen', 5, ctx, rand), null);
    const v = botVotePick('citizen', 5, { alive: all6, roles: roles6, known: {} }, rand);
    assert.ok(v === 0 || (v !== 5 && all6.includes(v)));
    const mv = botVotePick('mafia', 1, { alive: all6, roles: roles6, mates: [2] }, rand);
    assert.ok(mv === 0 || ![1, 2].includes(mv));
  }
  assert.equal(botVotePick('police', 4, { alive: all6, roles: roles6, known: { 2: 'mafia' } }, () => 0.5), 2);
});

test('봇만 모아 끝까지 돌리면 항상 승부가 난다(시뮬레이션)', () => {
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
    for (let seed = 1; seed <= 20; seed++) {
      const rand = seeded(seed * 31 + n);
      const slots = Array.from({ length: n }, (_, i) => i + 1);
      const roles = assignRoles(slots, rand);
      let alive = slots.slice();
      let win = null;
      let guard = 0;
      while (!win && guard++ < 30) {
        const mafiaVotes = {};
        for (const s of alive.filter((x) => roles[x] === 'mafia')) mafiaVotes[s] = botNightPick('mafia', s, { alive, roles, mates: alive.filter((x) => roles[x] === 'mafia') }, rand);
        const doc = alive.find((x) => roles[x] === 'doctor');
        const pol = alive.find((x) => roles[x] === 'police');
        const night = resolveNight({ alive, roles, mafiaVotes, doctorSave: doc ? botNightPick('doctor', doc, { alive, roles }, rand) : null, policeCheck: pol ? botNightPick('police', pol, { alive, roles }, rand) : null, rand });
        if (night.killed) alive = alive.filter((x) => x !== night.killed);
        win = checkWin(alive, roles);
        if (win) break;
        const votes = {};
        for (const s of alive) votes[s] = botVotePick(roles[s], s, { alive, roles, mates: alive.filter((x) => roles[x] === 'mafia') }, rand);
        const tv = tallyVotes(votes, alive);
        if (tv.candidate) alive = alive.filter((x) => x !== tv.candidate);
        win = checkWin(alive, roles);
      }
      assert.ok(win, `${n}명 씨앗 ${seed}: 끝나야 한다`);
    }
  }
});
