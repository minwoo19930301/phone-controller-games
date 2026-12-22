// 마피아 게임 균형 모의실험: 게임이 쓰는 logic.mjs 의 역할 수·밤 처리·시간표로 수천 판을 돌립니다.
// 표를 보려면: node scripts/test-mafia-balance.mjs
// 봇 모형: 낮마다 토론에서 의심 대상 한 명이 떠오르고(마피아일 확률 = 남은 마피아 비율 + SKILL),
// 시민은 각자 FOLLOW 확률로 따르고, 마피아는 시민 한 명에게 표를 모읍니다. 경찰이 마피아를 찾으면 알려서 표가 모입니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/mafia/logic.mjs';

const SKILL = 0.12;
const FOLLOW = 0.62;
const PACE = { night: 0.6, vote: 0.6, day: 0.75 };

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function playOne(n, extras, rand, { discuss = 45, lazy = false, full = false } = {}) {
  const pick = (a) => a[Math.floor(rand() * a.length)];
  let alive = Array.from({ length: n }, (_, i) => i + 1);
  const roles = L.assignRoles(alive, rand, extras);
  const known = {}; // 경찰이 알아낸 것
  const open = new Set(); // 모두가 아는 마피아(경찰·기자 공개)
  let claimed = null, armorUsed = false, reporterUsed = false, elapsed = 0, day = 0, final = false;
  const kill = (s) => { alive = alive.filter((x) => x !== s); open.delete(s); };
  // full=false: 보통 속도(밤·투표는 모두 고르면 일찍 끝남), full=true: 모든 시간을 끝까지
  const sec = (stage) => { elapsed += (full ? 1 : PACE[stage] || 1) * L.stageSeconds(stage, { alive: alive.length, discuss, final }); };
  sec('roles');
  for (;;) {
    day++;
    sec('night');
    const mafia = alive.filter((s) => roles[s] === 'mafia');
    const town = alive.filter((s) => roles[s] !== 'mafia');
    const mafiaVotes = {};
    if (!lazy) {
      const want = claimed && alive.includes(claimed) && rand() < 0.8 ? claimed : null;
      const t1 = want || pick(town);
      const t2 = pick(town);
      mafia.forEach((m, i) => { mafiaVotes[m] = i % 3 === 2 ? t2 : t1; });
    }
    const doctorSaves = {}, policeChecks = {};
    if (!lazy) {
      for (const d of alive.filter((s) => roles[s] === 'doctor')) doctorSaves[d] = claimed && alive.includes(claimed) && rand() < 0.5 ? claimed : pick(alive);
      for (const p of alive.filter((s) => roles[s] === 'police')) policeChecks[p] = pick(alive.filter((s) => s !== p && !(s in known)));
    }
    let rpick = null;
    const rep = alive.find((s) => roles[s] === 'reporter');
    if (!lazy && rep && !reporterUsed && day >= 2) rpick = pick(alive.filter((s) => s !== rep));
    const r = L.resolveNight({ alive, roles, mafiaVotes, doctorSaves, policeChecks, reporterPick: rpick, reporterUsed, armorUsed, day, peace: day === 1 && L.peaceFirstNight(n), rand });
    for (const c of r.checks) known[c.target] = c.isMafia;
    if (r.armored.length) armorUsed = true;
    if (r.report) { reporterUsed = true; if (r.report.role === 'mafia') open.add(r.report.target); }
    r.killed.forEach(kill);
    sec('dawn');
    let w = L.checkWin(alive, roles);
    if (w) return { w, elapsed, day };
    // 낮
    let executed = dayVote();
    if (executed != null) kill(executed);
    w = L.checkWin(alive, roles);
    if (w) return { w, elapsed, day };
    if (elapsed >= L.lastCall({ discuss })) {
      // 마지막 재판: 밤 없이 토론과 투표 한 번(낮 투표와 똑같이 집계)
      final = true;
      executed = dayVote();
      return { w: L.finalWinner(executed, roles), elapsed, day, final: true };
    }
  }

  function dayVote() {
    sec('day');
    sec('vote');
    const mAlive = alive.filter((s) => roles[s] === 'mafia');
    const tAlive = alive.filter((s) => roles[s] !== 'mafia');
    const p = alive.find((s) => roles[s] === 'police');
    if (p) {
      const found = alive.filter((s) => known[s]);
      if (found.length && rand() < 0.75) { found.forEach((s) => open.add(s)); claimed = p; }
    }
    const votes = {};
    if (!lazy) {
      const openM = [...open].filter((s) => alive.includes(s));
      const suspect = openM.length ? openM[0] : rand() < mAlive.length / alive.length + SKILL ? pick(mAlive) : pick(tAlive);
      const scape = roles[suspect] === 'mafia' ? pick(tAlive) : suspect;
      for (const v of alive) {
        if (roles[v] === 'mafia') votes[v] = scape;
        else votes[v] = rand() < (openM.length ? 0.88 : FOLLOW) ? suspect : pick(alive.filter((s) => s !== v));
      }
    }
    const tv = L.tallyVotes(votes, alive);
    sec('tally');
    sec('exec');
    return tv.candidate;
  }
}

export function run(n, extras, games = 4000, opts) {
  const rand = seeded(1000 + n * 7 + (extras ? 1 : 0));
  let town = 0, max = 0, sum = 0, finals = 0;
  for (let i = 0; i < games; i++) {
    const g = playOne(n, extras, rand, opts);
    if (g.w === 'town') town++;
    if (g.final) finals++;
    max = Math.max(max, g.elapsed);
    sum += g.elapsed;
  }
  return { town: town / games, max, mean: sum / games, finals: finals / games };
}

export const SIZES = [6, 8, 12, 16, 20];

test('6·8·12·16·20명에서 양 팀 승률이 40~60%(특수 직업 켬·끔)', () => {
  // 토론 시간 설정마다 실제로 쓰이는 초(큰 판은 45초까지)로 돌립니다.
  for (const extras of [true, false]) {
    for (const n of SIZES) {
      for (const discuss of new Set(['auto', '30', '45', '60', '90'].map((c) => L.discussSeconds(c, n)))) {
        const r = run(n, extras, 4000, { discuss });
        assert.ok(r.town >= 0.4 && r.town <= 0.6, `${n}명 extras=${extras} 토론 ${discuss}초 시민 ${(r.town * 100).toFixed(1)}%`);
      }
    }
  }
});

test('어떤 설정이어도 12분 안에 끝난다(시간을 끝까지 다 써도)', () => {
  for (const choice of ['auto', '30', '45', '60', '90']) {
    for (let n = 4; n <= 20; n++) {
      const discuss = L.discussSeconds(choice, n);
      for (const lazy of [false, true]) {
        const r = run(n, true, 150, { discuss, lazy, full: true });
        assert.ok(r.max <= 720, `${n}명 토론 ${discuss} lazy=${lazy}: ${r.max}초`);
      }
    }
  }
});

// 큰 화면이 실제로 쓰는 봇(botNightPick·botVotePick)끼리의 판. 빈자리는 4명까지 봇이 채웁니다.
export function botGame(n, rand) {
  let alive = Array.from({ length: n }, (_, i) => i + 1);
  const roles = L.assignRoles(alive, rand), known = {}, accused = new Set();
  let armorUsed = false, reporterUsed = false, saved = {};
  const matesOf = (s) => (roles[s] === 'mafia' ? alive.filter((x) => x !== s && roles[x] === 'mafia') : []);
  for (let day = 1; day < 30; day++) {
    const picks = Object.fromEntries(alive.map((s) => [s, L.botNightPick(roles[s], s, { alive, roles, mates: matesOf(s), lastSaved: saved[s], day, reporterUsed }, rand)]));
    const rep = alive.find((s) => roles[s] === 'reporter');
    const r = L.resolveNight({ alive, roles, mafiaVotes: picks, doctorSaves: picks, policeChecks: picks, reporterPick: rep ? picks[rep] : null, reporterUsed, armorUsed, day, peace: day === 1 && L.peaceFirstNight(n), rand });
    saved = picks;
    if (r.armored.length) armorUsed = true;
    if (r.report) { reporterUsed = true; if (r.report.role === 'mafia') accused.add(r.report.target); }
    for (const c of r.checks) (known[c.by] = known[c.by] || {})[c.target] = c.isMafia ? 'mafia' : 'clear';
    alive = alive.filter((s) => !r.killed.includes(s));
    let w = L.checkWin(alive, roles);
    if (w) return w;
    for (const s of alive) for (const [k, v] of Object.entries(known[s] || {})) if (v === 'mafia') accused.add(Number(k));
    const votes = {};
    for (const s of L.shuffle(alive, rand)) votes[s] = L.botVotePick(roles[s], s, { alive, roles, mates: matesOf(s), known: known[s] || {}, votes, accused: [...accused] }, rand);
    const out = L.tallyVotes(votes, alive).candidate;
    if (out) alive = alive.filter((s) => s !== out);
    w = L.checkWin(alive, roles);
    if (w) return w;
  }
  return 'none';
}
test('게임 속 봇끼리 해도 한쪽으로 기울지 않는다(4~12명)', () => {
  const rand = seeded(77);
  for (const n of [4, 6, 8, 12]) {
    let town = 0;
    for (let i = 0; i < 3000; i++) if (botGame(n, rand) === 'town') town++;
    assert.ok(town / 3000 >= 0.38 && town / 3000 <= 0.62, `${n}명 봇 판 시민 ${(town / 30).toFixed(1)}%`);
  }
});

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()) && process.env.TABLE !== '0') {
  console.log('인원 | 특수 | 마피아/경찰/의사 | 시민 승 | 마피아 승 | 평균(분) | 끝까지 썼을 때 최장(분) | 마지막 재판');
  for (const n of [4, 5, ...SIZES, 7, 9, 10, 11, 13, 14, 15, 17, 18, 19].sort((a, b) => a - b)) {
    for (const extras of [true, false]) {
      const discuss = L.discussSeconds('auto', n);
      const r = run(n, extras, 4000, { discuss });
      console.log(`${n} | ${extras ? '켬' : '끔'} | ${['mafia', 'police', 'doctor'].map((k) => L.roleCounts(n, extras)[k]).join('/')} | ${(r.town * 100).toFixed(1)}% | ${(100 - r.town * 100).toFixed(1)}% | ${(r.mean / 60).toFixed(1)} | ${(run(n, extras, 600, { full: true, discuss }).max / 60).toFixed(1)} | ${(r.finals * 100).toFixed(1)}%`);
    }
  }
}
