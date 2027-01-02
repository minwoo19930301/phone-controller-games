// 오케스트라 새 악기(오르간·하프·손목 캐스터네츠)와 50명 단위 시험: node --test scripts/test-orchestra-instruments.mjs
// 브라우저용 모듈(/orchestra/..., /common/...)을 public/ 파일로 풀어 ES 모듈로 불러옵니다(이 저장소의 .js 는 node 에서 CommonJS 로 읽힘).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

const ROOT = new URL('../public', import.meta.url).pathname;
const hooks = `
const ROOT = ${JSON.stringify(ROOT)};
export async function resolve(spec, ctx, next) {
  if (spec.startsWith('/common/') || spec.startsWith('/orchestra/')) return { url: ${JSON.stringify(pathToFileURL(ROOT).href)} + spec, format: 'module', shortCircuit: true };
  return next(spec, ctx);
}
export async function load(url, ctx, next) {
  if (url.startsWith('file:') && url.includes('/public/')) return next(url, { ...ctx, format: 'module' });
  return next(url, ctx);
}`;
register('data:text/javascript,' + encodeURIComponent(hooks));

const parts = await import('/orchestra/parts.js');
const gesture = await import('/orchestra/gesture.js');
globalThis.location = new URL('http://localhost/orchestra/');
const { PLAYER_COLORS } = await import('/common/settings.js');
const { SONGS, chordAt } = await import('/common/music/songs.js');
const { INSTRUMENTS, INST_ORDER, MAX_PLAYERS, buildPart, harpStrings, harpPlan, keyChord, HARP_FREE, windowFor } = parts;
const { createFlick, createHarpTracker } = gesture;

test('50명 · 역할 22가지, 서버 자리도 50', () => {
  assert.equal(MAX_PLAYERS, 50);
  assert.equal(INST_ORDER.length, 22);
  assert.equal(new Set(INST_ORDER).size, 22);
  for (const k of ['organ', 'harp', 'piano', 'castanets']) assert.ok(INST_ORDER.includes(k) && INSTRUMENTS[k], k);
  assert.equal(INSTRUMENTS.organ.kind, 'keys');
  assert.equal(INSTRUMENTS.harp.kind, 'harp');
  assert.ok(INSTRUMENTS.castanets.motion, '캐스터네츠는 동작 센서(iPhone 권한 창)를 씁니다');
  const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const entry = /orchestra:\s*\{[^}]*\}/.exec(server)[0];
  assert.match(entry, /max:\s*50/);
  for (let slot = 1; slot <= MAX_PLAYERS; slot++) {
    assert.match(PLAYER_COLORS[slot], /^#[0-9a-f]{6}$/i, String(slot));
  }
  // 하프는 탭 판정 창을 씁니다
  assert.deepEqual(windowFor('harp', 'normal'), windowFor('castanets', 'normal'));
});

test('조 이름 → 으뜸화음', () => {
  assert.deepEqual(keyChord('D'), { root: 2, ivs: [0, 4, 7] });
  assert.deepEqual(keyChord('Am'), { root: 9, ivs: [0, 3, 7] });
  assert.deepEqual(keyChord('F#m'), { root: 6, ivs: [0, 3, 7] });
  assert.deepEqual(keyChord('Bb'), { root: 10, ivs: [0, 4, 7] });
});

test('하프 줄 1~5: 곡의 지금 화음 음으로, 낮은 음 → 높은 음', () => {
  assert.deepEqual(harpStrings(null, 0), HARP_FREE);
  let checked = 0;
  for (const song of SONGS) {
    for (let b = 0; b < song.beats; b += 0.5) {
      const ms = harpStrings(song, b);
      assert.equal(ms.length, 5, `${song.id} @${b}`);
      for (let i = 1; i < 5; i++) assert.ok(ms[i] > ms[i - 1], `${song.id} @${b} 오름차순 ${ms}`);
      assert.ok(ms[0] >= 50 && ms[4] <= 90, `${song.id} @${b} 음역 ${ms}`);
      const c = chordAt(song, b);
      // 화음이 바뀌는 바로 앞(0.12박)은 다음 화음 줄을 미리 씁니다
      const c2 = chordAt(song, b + 0.12);
      if (!c || c !== c2) continue;
      const pcs = c.ivs.map((iv) => (c.root + iv) % 12);
      for (const m of ms) assert.ok(pcs.includes(m % 12), `${song.id} @${b} ${c.name}: ${ms}`);
      checked++;
    }
  }
  assert.ok(checked > 1000, `확인한 박 ${checked}`);
});

test('하프 줄은 화음이 바뀌어도 크게 뛰지 않음(앞 화음과 가깝게)', () => {
  for (const song of SONGS) {
    const plan = harpPlan(song);
    for (let i = 1; i < plan.length; i++) assert.ok(Math.abs(plan[i].strings[0] - plan[i - 1].strings[0]) <= 7, `${song.id} ${plan[i - 1].strings} → ${plan[i].strings}`);
  }
});

test('하프 악보: 줄 번호와 음이 그 박의 줄과 같고, 쉬움 < 보통 < 어려움', () => {
  for (const song of SONGS) {
    const counts = {};
    for (const diff of ['easy', 'normal', 'hard']) {
      const p = buildPart(song, 'harp', diff);
      counts[diff] = p.notes.length;
      assert.ok(p.notes.length > 4, `${song.id} ${diff}`);
      for (const n of p.notes) {
        assert.ok(n.str >= 0 && n.str <= 4, `str ${n.str}`);
        assert.equal(n.m, harpStrings(song, n.b)[n.str], `${song.id} ${diff} @${n.b}`);
        assert.ok(n.b < song.beats);
      }
      for (let i = 1; i < p.notes.length; i++) assert.ok(p.notes[i].b > p.notes[i - 1].b, '박 순서');
    }
    assert.ok(counts.easy <= counts.normal && counts.normal < counts.hard, `${song.id} ${JSON.stringify(counts)}`);
  }
});

test('오르간 악보: 화음(harmony) 파트, 오르간 음역', () => {
  for (const song of SONGS) {
    const p = buildPart(song, 'organ', 'normal');
    assert.ok(p.notes.length > 4, song.id);
    for (const n of p.notes) assert.ok(n.m >= 48 && n.m <= 84, `${song.id} ${n.m}`);
  }
});

// ───────── 손목 털기(가짜 센서 값) ─────────
// 60Hz 로 값을 흘려보냅니다. f(t초) → { lin:[..], rot:[..] }
function run(fn, sec, diff = 'easy', seed = 1) {
  const fl = createFlick({ diff: () => diff });
  let s = seed;
  const noise = (k) => { s = (s * 16807) % 2147483647; return ((s / 2147483647) * 2 - 1) * k; };
  const ev = [];
  for (let i = 0; i < sec * 60; i++) {
    const t = i / 60;
    const d = fn(t, noise);
    const e = fl.feed({ t: t * 1000, lin: d.lin, rot: d.rot });
    if (e) ev.push(e);
  }
  return ev;
}
const pulse = (t, at, w) => Math.exp(-(((t - at) / w) ** 2));
const still = (t, n) => ({ lin: [n(0.15), n(0.15), n(0.15)], rot: [n(4), n(4), n(4)] });

test('가만히 들고 있거나 폰 진동(햅틱)만 있으면 안 침', () => {
  assert.equal(run(still, 3).length, 0);
  // 진동 모터: 가속도만 짧게 흔들리고 회전은 거의 없음
  const buzz = (t, n) => ({ lin: [Math.sin(t * 900) * 4 * pulse(t, 1, 0.03), n(0.2), n(0.2)], rot: [n(8), n(8), n(8)] });
  assert.equal(run(buzz, 2).length, 0);
  // 걷기·폰 옮기기: 느린 큰 움직임
  const walk = (t, n) => ({ lin: [Math.sin(t * 6) * 3, Math.cos(t * 6) * 2, n(0.5)], rot: [Math.sin(t * 3) * 60, n(10), n(10)] });
  assert.equal(run(walk, 4).length, 0);
});

test('손목을 탁 털면 딸깍 한 번', () => {
  const flick = (t, n) => ({ lin: [18 * pulse(t, 1, 0.04), 6 * pulse(t, 1, 0.05), n(0.2)], rot: [n(5), 520 * pulse(t, 1, 0.05), n(5)] });
  const ev = run(flick, 2);
  assert.equal(ev.length, 1, JSON.stringify(ev));
  assert.equal(ev[0].type, 'click');
  assert.ok(Math.abs(ev[0].t - 1000) < 70, `잡은 시각 ${ev[0].t}`);
  assert.ok(ev[0].vel >= 0.35 && ev[0].vel <= 1);
  // 박자에 맞춰 네 번(0.5초 간격) → 네 번
  const four = (t, n) => { let r = 0, a = 0; for (const at of [0.5, 1, 1.5, 2]) { r += 480 * pulse(t, at, 0.05); a += 16 * pulse(t, at, 0.04); } return { lin: [a, n(0.2), n(0.2)], rot: [n(5), r, n(5)] }; };
  const ev4 = run(four, 3);
  assert.deepEqual(ev4.map((e) => e.type), ['click', 'click', 'click', 'click']);
});

test('어려움은 약한 털기를 안 받음, 쉬움은 받음', () => {
  const weak = (t, n) => ({ lin: [9 * pulse(t, 1, 0.04), n(0.2), n(0.2)], rot: [n(5), 240 * pulse(t, 1, 0.05), n(5)] });
  assert.equal(run(weak, 2, 'easy').length, 1);
  assert.equal(run(weak, 2, 'hard').length, 0);
});

test('빠르게 흔들면 드르륵(딸깍이 여러 번 쏟아지지 않음)', () => {
  // 1초 동안 7Hz 로 손목을 앞뒤로(반 왕복마다 회전 봉우리)
  const shake = (t, n) => {
    const on = t > 0.5 && t < 1.5 ? 1 : 0;
    return { lin: [on * 14 * Math.sin(t * 2 * Math.PI * 7), n(0.3), n(0.3)], rot: [n(5), on * 600 * Math.cos(t * 2 * Math.PI * 7), n(5)] };
  };
  const ev = run(shake, 2.2);
  const rolls = ev.filter((e) => e.type === 'roll').length;
  const clicks = ev.filter((e) => e.type === 'click').length;
  assert.ok(rolls >= 2, JSON.stringify(ev.map((e) => e.type)));
  assert.ok(clicks <= 2, `처음 두 번까지만 딸깍 (${clicks})`);
  // 드르륵 사이는 ROLL_GAP 보다 좁지 않음
  const rt = ev.filter((e) => e.type === 'roll').map((e) => e.t);
  for (let i = 1; i < rt.length; i++) assert.ok(rt[i] - rt[i - 1] >= gesture.ROLL_GAP - 1);
});

// ───────── 하프 줄 지나가기 ─────────
const XS = [50, 150, 250, 350, 450];
test('줄을 톡: 가장 가까운 줄 하나', () => {
  const h = createHarpTracker({ xs: XS });
  assert.deepEqual(h.down(1, 160), [1]);
  h.up(1);
  assert.deepEqual(h.down(2, 10), [0]);
  assert.deepEqual(h.down(3, 499), [4]);
});

test('쓸기: 지나간 줄을 순서대로 하나씩, 빠르게 쓸어도 안 건너뜀', () => {
  const h = createHarpTracker({ xs: XS });
  assert.deepEqual(h.down(1, 20), [0]);
  assert.deepEqual(h.move(1, 480), [1, 2, 3, 4]); // 한 번에 크게 움직여도 다섯 줄 다
  assert.deepEqual(h.move(1, 400), []); // 4번 줄 옆으로 살짝 되돌아옴(넘지 않음)
  assert.deepEqual(h.move(1, 330), [3]); // 4번을 지나 3번 줄을 넘음(4번은 방금 뜯은 줄이라 쉬는 중 → 4번에서 충분히 멀어진 뒤라 3번만)
  // 오른쪽에서 왼쪽으로 쓸면 높은 줄부터
  const g = createHarpTracker({ xs: XS });
  g.down(9, 499);
  assert.deepEqual(g.move(9, 0), [3, 2, 1, 0]);
});

test('줄 위에 손가락을 둔 채 떨려도 다시 안 울림', () => {
  const h = createHarpTracker({ xs: XS });
  assert.deepEqual(h.down(1, 240), [2]);
  // 2번 줄(x 250)을 넘나드는 작은 떨림
  for (const x of [252, 247, 254, 246, 251, 249, 255]) assert.deepEqual(h.move(1, x), []);
  // 줄 옆을 눌렀다가 그 줄을 지나 끌어도 한 번만
  const g = createHarpTracker({ xs: XS });
  assert.deepEqual(g.down(1, 112), [1]);
  assert.deepEqual(g.move(1, 160), []);
  assert.deepEqual(g.move(1, 200), []);
  assert.deepEqual(g.move(1, 260), [2]);
  // 멀리 갔다가 되돌아와 다시 넘으면 그때는 다시 울림
  assert.deepEqual(g.move(1, 330), []);
  assert.deepEqual(g.move(1, 240), [2]);
});

test('두 손가락은 따로', () => {
  const h = createHarpTracker({ xs: XS });
  assert.deepEqual(h.down('a', 40), [0]);
  assert.deepEqual(h.down('b', 460), [4]);
  assert.deepEqual(h.move('a', 160), [1]);
  assert.deepEqual(h.move('b', 340), [3]);
  h.up('a');
  assert.deepEqual(h.move('a', 300), []);
});

test('자이로 없는 폰: 가속도만으로도 털기를 잡고, 가만히 있으면 안 침', () => {
  const run2 = (fn, sec) => {
    const fl = createFlick({ diff: () => 'easy', gyro: () => false });
    const ev = [];
    let s = 3;
    const n = (k) => { s = (s * 16807) % 2147483647; return ((s / 2147483647) * 2 - 1) * k; };
    for (let i = 0; i < sec * 60; i++) { const t = i / 60; const d = fn(t, n); const e = fl.feed({ t: t * 1000, lin: d.lin, rot: [0, 0, 0] }); if (e) ev.push(e); }
    return ev;
  };
  assert.equal(run2((t, n) => ({ lin: [n(0.3), n(0.3), n(0.3)] }), 3).length, 0);
  const ev = run2((t, n) => ({ lin: [17 * pulse(t, 1, 0.04), 6 * pulse(t, 1, 0.05), n(0.2)] }), 2);
  assert.deepEqual(ev.map((e) => e.type), ['click']);
});


test('모든 곡과 난이도에서 새 파트를 연주할 수 있고 악기 음역에 맞는다', () => {
  for (const [key, kind, lo, hi] of [['cello','bow',36,72],['bass','bow',28,55],['flute','wind',60,96],['glock','keys',79,103],
    ['viola','bow',48,81], ['trombone','wind',40,72], ['piccolo','wind',74,103], ['oboe','wind',58,91],
    ['clarinet','wind',50,89], ['marimba','keys',45,84], ['celesta','keys',60,96], ['timpani','strike',36,47]]) {
    assert.ok(INST_ORDER.includes(key) && parts.ICONS[key]);
    assert.equal(INSTRUMENTS[key].synth, key);
    assert.equal(INSTRUMENTS[key].kind, kind);
    for (const song of SONGS) for (const diff of parts.DIFFS) {
      const p = buildPart(song, key, diff);
      assert.ok(p.notes.length > 4, song.id + ' ' + key);
      assert.equal(p.sustain, ['bow','wind'].includes(kind));
      assert.ok(p.lo >= lo && p.hi <= hi);
      for (const [i,n] of p.notes.entries()) {
        assert.equal(n.i, i);
        assert.ok(n.d > 0 && n.b < song.beats && (!i || n.b > p.notes[i-1].b));
        if (kind === 'wind') {
          assert.ok(n.valves >= 0 && n.valves < 8);
          if (key === 'trombone') {
            assert.ok(n.valves <= 6);
            assert.equal(parts.slidePitch(n.valves, n.m), n.m);
          } else assert.equal(parts.flutePitch(n.valves, n.m), n.m);
        } else if (kind === 'bow') {
          const opens = INSTRUMENTS[key].open;
          assert.ok(opens[n.str] <= n.m && (n.str === 3 || opens[n.str+1] > n.m));
        }
      }
    }
  }
});

test('트롬본 슬라이드 7단은 같은 배음에서 한 칸마다 반음씩 내려간다', () => {
  for (let position = 0; position < 7; position++) {
    const pitch = 46 - position;
    assert.equal(parts.slideFor(pitch), position);
    assert.equal(parts.slidePitch(position, 46), pitch);
  }
});

test('팀파니 음높이가 곡의 근음을 따른다', () => {
  for (const song of SONGS) for (const n of buildPart(song, 'timpani', 'normal').notes) {
    const chord = chordAt(song, n.b);
    if (chord) assert.equal(n.m % 12, chord.root % 12);
  }
});

const { ensembleMix } = await import('/orchestra/mix.mjs');
const { bowNote, moveBow, malletGap, pianoKey, pianoSide, pianoFingering, noteStrength } = await import('/orchestra/motion.mjs');

test('좌석별 음량과 팬, 50명 유니즌의 시간·음정 분산', () => {
  assert.deepEqual(ensembleMix([]), []);
  const seats = Array.from({ length: 50 }, (_, i) => ({ inst: 'violin', x: (i - 24.5) * .4 }));
  const solo = ensembleMix(seats.slice(0, 1))[0];
  const mix = ensembleMix(seats);
  assert.equal(solo.offset, 0);
  assert.equal(solo.cents, 0);
  assert.ok(mix[0].pan < 0 && mix[49].pan > 0);
  assert.ok(mix.every(p => Math.abs(p.pan) <= .5 && Math.abs(p.cents) < 2.5));
  assert.ok(Math.abs(mix.reduce((sum, p) => sum + p.cents, 0)) < 1e-7);
  assert.equal(new Set(mix.map(p => p.offset)).size, 50);
  assert.ok(mix.every(p => p.offset >= 0 && p.offset <= .01 && p.gain > 0 && p.gain < solo.gain / 7));
  const pair = ensembleMix([{ inst: 'violin', x: -2 }, { inst: 'viola', x: 2 }]);
  assert.equal(pair[0].gain, solo.gain);
  assert.ok(pair[1].gain < pair[0].gain);
  assert.ok(pair.every(p => p.offset === 0));
});

test('활의 진행 방향과 운지, 넓은 좌석 배치에서도 손이 활 밖으로 벗어나지 않음', () => {
  for (const inst of ['violin', 'viola', 'cello', 'bass']) {
    const open = INSTRUMENTS[inst].open;
    for (let i = 0; i < 4; i++) {
      const n = bowNote(open, open[i]);
      assert.equal(n.finger, -1);
      assert.equal(n.across, (i - 1.5) / 1.5);
      assert.equal(n.shift, 0);
    }
    assert.ok(bowNote(open, open[3] + 12).shift > 0);
    assert.equal(bowNote(open, open[3], 0).across, -1);
    const bow = { note: bowNote(open, open[3] + 11), distance: .25, dir: 1, velocity: 0, across: 0, shift: 0,
      long: ['bass','cello'].includes(inst), bass: inst === 'bass' };
    moveBow(bow, .12, .8);
    const forward = bow.distance;
    assert.ok(forward > .25);
    bow.dir = -1;
    moveBow(bow, .12, .8);
    assert.ok(bow.distance < forward);
    for (let i = 0; i < 160; i++) {
      moveBow(bow, i % 2 ? .08 : .018, 1);
      assert.ok(bow.distance >= (bow.bass ? .22 : bow.long ? .17 : .098));
      assert.ok(bow.distance <= (bow.long ? .395 : .475));
    }
    assert.ok(bow.shift > .01 && bow.across > .99);
    moveBow(bow, .25, 0);
    const stopped = bow.distance;
    moveBow(bow, .25, 0);
    assert.ok(Math.abs(stopped - bow.distance) < .0001);
  }
});

test('건반 88개의 방향·흑건, 음표 종료와 타악기 접촉·반동', () => {
  const keys = Array.from({ length: 88 }, (_, i) => pianoKey(i + 21, 1.224));
  assert.equal(keys.filter(k => k.black).length, 36);
  assert.ok(keys.every((k, i) => !i || k.x < keys[i - 1].x));
  assert.equal(keys[0].x, -keys.at(-1).x);
  assert.equal(noteStrength(.8, .09, .15), .8);
  assert.ok(noteStrength(.8, 1.2, .15) < .002);
  assert.equal(malletGap(.04, 1), 0);
  assert.ok(malletGap(.14, 1) > malletGap(.14, .25));
  assert.equal(malletGap(.5, 1), malletGap(Infinity, 1));
  for (let i = 0; i < 600; i++) {
    const gap = malletGap(i * .001, .8);
    assert.ok(gap >= 0 && gap <= .18);
  }
});

test('건반 중앙에서 손이 교차하지 않고, 손끝으로 선택한 건반을 누른다', () => {
  for (const width of [1.224, .77, .77 * .73]) {
    const palm = { L: .155, R: -.155 };
    for (let midi = 21; midi <= 108; midi++) {
      const sd = pianoSide(midi);
      const key = pianoFingering(midi, width, palm[sd]);
      palm[sd] = key.palm;
      assert.ok(palm.L - palm.R >= .105);
      assert.equal(sd, key.x < 0 ? 'R' : 'L');
      const offset = [-.049, -.027, 0, .028][key.finger];
      const fingertip = key.palm + Math.sign(key.palm) * offset;
      if (midi >= 36 && midi <= 96) assert.ok(Math.abs(fingertip - key.x) < .003, String(midi));
    }
  }
});

const { props, propMaterials } = await import('/orchestra/props.js');
const { aimRod, bowStroke, holdStick, aimStick, fluteGrip } = await import('/orchestra/grips.js');
const { perform } = await import('/orchestra/performer.js');
const { makeHuman } = await import('/common/human.js');
const V = (...coords) => new THREE.Vector3(...coords);
// Geometry and transforms are real. Texture painting needs no GL context.
const gradient = () => ({ addColorStop() {} });
const context = new Proxy({ createLinearGradient: gradient, createRadialGradient: gradient },
  { get: (target, key) => target[key] ?? (() => {}) });
globalThis.document = { createElement: () => ({ getContext: () => context }) };
try { propMaterials(); } finally { delete globalThis.document; }

test('네 현에서 활털이 실제 현에 닿고 운지 손목과 끝핀이 흔들리지 않는다', () => {
  for (const kind of ['violin', 'viola', 'cello', 'bass']) {
    const upright = kind === 'cello' || kind === 'bass';
    const inst = props[kind](), length = kind === 'bass' ? .68 : kind === 'cello' ? .7 : .72;
    if (upright) {
      const bounds = new THREE.Box3().setFromObject(inst, true);
      assert.ok(Math.abs(bounds.min.y) < .0004, kind);
    } else aimRod(inst, V(.68, .14, .72), V(-.62, .78, 0));
    inst.updateMatrixWorld(true);
    if (!upright) {
      const rest = inst.localToWorld(inst.userData.chin.clone());
      const up = V(0, 0, 1).applyQuaternion(inst.quaternion);
      const ray = new THREE.Raycaster(rest.clone().addScaledVector(up, .02), up.negate());
      const hit = ray.intersectObject(inst.children.find(o => o.material === propMaterials().ebony))[0];
      assert.ok(hit && hit.point.distanceTo(rest) < .001, kind);
    }
    const steel = inst.children.find(o => o.material === propMaterials().steel);
    const bow = props.bow(length), gripL = new THREE.Object3D(), gripR = new THREE.Object3D();
    const stroke = { velocity: 0, shift: 0, note: { finger: -1 }, bass: kind === 'bass' };
    const m = { kind, phase: 0, extra: { inst, bow, gripL, gripR, stroke, handScale: 1, neckY: upright ? .24 : .235 } };
    let wrist;
    for (const u of [-1, -1/3, 1/3, 1]) {
      let lastX = Infinity;
      for (const distance of [upright ? .22 : .098, .31, upright ? .395 : .475]) {
        Object.assign(stroke, { across: u, distance });
        bowStroke(m, 1);
        assert.ok(gripR.position.x < lastX, kind);
        lastX = gripR.position.x;
        wrist ??= gripL.quaternion.clone();
        assert.ok(gripL.quaternion.angleTo(wrist) < 1e-6);
        const frog = bow.localToWorld(V(.065 - length / 2, 0, 0));
        assert.ok(frog.distanceTo(gripR.position) < 1e-6);
        const hair = bow.localToWorld(V(.065 - length / 2 + distance, -.0225, 0));
        const normal = V(0, 1, 0).applyQuaternion(bow.quaternion);
        const ray = new THREE.Raycaster(hair.clone().addScaledVector(normal, .01), normal.negate());
        const hit = ray.intersectObject(steel)[0];
        assert.ok(hit && hit.point.distanceTo(hair) < .002, kind);
      }
    }
  }
});

test('수석 현악기 네 종류에서 선택한 손끝의 패드가 줄 위에 놓인다', () => {
  const h = makeHuman({ tier: 'hero', rigOnly: true, build: { height: 1.72 } });
  const p = {
    h, tier: 'hero', hands: {},
    setHand(side, pose) { this.hands[side] = pose; h.hand(side, pose); },
  };
  const fingers = ['index', 'middle', 'ring', 'pinky'];
  // Distal/middle segment lengths in the shared hand rig.
  const tips = [22 / 27, 24 / 30, 23 / 28, 20 / 22];
  for (const kind of ['violin', 'viola', 'cello', 'bass']) {
    const inst = props[kind](), { contact, span, crown, nut } = inst.userData;
    const stroke = { velocity: 0, distance: .25, note: {} };
    const gripL = new THREE.Object3D(), gripR = new THREE.Object3D();
    const extra = { inst, gripL, gripR, bow: props.bow(), stroke, handScale: h.spec.S.handS, neckY: .235 };
    const m = { kind, p, extra, phase: 0, touch: { L: {} } };
    for (const u of [-1, -1/3, 1/3, 1]) {
      stroke.across = u;
      const a = inst.localToWorld(V(u * span, contact.y, contact.z - crown * u * u));
      const b = inst.localToWorld(V(u * nut.x, nut.y, nut.z));
      const string = new THREE.Line3(a, b);
      for (const [i, finger] of fingers.entries()) {
        stroke.note.finger = i;
        stroke.shift = i === 3 ? .059 : 0;
        bowStroke(m, 1);
        perform(m, 0, 0, 1, 0);
        h.update(0);
        const last = h.bones[finger + '3L'];
        const pad = last.localToWorld(last.position.clone().multiplyScalar(tips[i]));
        gripL.localToWorld(h.socket('hand.L').worldToLocal(pad));
        const near = string.closestPointToPoint(pad, true, V());
        const height = pad.z - near.z;
        assert.ok(height > .003 && pad.distanceTo(near) < .014, kind + ' ' + finger);
      }
    }
  }
  h.dispose();
});

test('플루트와 피콜로는 50인 공연과 근접 장면 모두 양손의 세 손가락이 키에 닿는다', t => {
  for (const tier of ['mid','hero']) for (const instrument of ['flute','piccolo']) {
    const h = makeHuman({ tier, rigOnly:true, build:{ height:1.73 } });
    t.after(()=>h.dispose());
    const p = { tier, h, hands:{}, setHand(side,pose){ this.hands[side]=pose; h.hand(side,pose); } };
    const horn = props[instrument]();
    const m = { kind:'flute', instrument, p, phase:0, extra:{ horn }, touch:{L:{},R:{}} };
    for (const side of ['L','R']) {
      const grip = fluteGrip(horn,side);
      for (const mask of [0,7]) {
        m.extra.mask=mask;
        perform(m,0,0,1,0);
        h.update(0);
        for (const [i,finger] of ['index','middle','ring'].entries()) {
          const last = h.bones[finger+'3'+side];
          const pad = last.localToWorld(last.position.clone().multiplyScalar([22/27,24/30,23/28][i]));
          grip.localToWorld(h.socket('hand.'+side).worldToLocal(pad).divideScalar(horn.scale.x));
          const x = horn.userData.keys[(side==='L'?0:6)+i];
          const key = horn.localToWorld(V(x,.0133,0));
          const distance = pad.distanceTo(key);
          assert.ok(mask ? distance<.013 && pad.y>key.y : distance>.014 && distance<.026,
            [instrument,tier,side,finger,mask,distance].join(' '));
        }
      }
    }
  }
});

test('큰북 옆의 심벌은 타점에서 제외하고 양손의 채는 목표점까지 정확히 뻗는다', () => {
  assert.equal(props.bassDrum().userData.cym, undefined);
  assert.ok(props.kit().userData.cym);
  for (const sd of ['L', 'R']) {
    const hand = new THREE.Object3D(), stick = props.stick('mallet');
    const tip = V(0, -.168, .252);
    const player = { hold: (socket, obj) => hand.add(obj) };
    const holder = holdStick(player, sd, hand, stick, V(0, .03, -.05), tip, .06);
    for (const dx of [-.4, 0, .4]) {
      const axis = V(dx, -.62, 1).normalize();
      const target = V(dx, .828, .14);
      hand.position.copy(target).addScaledVector(axis, -holder.userData.len);
      aimStick(hand, axis);
      assert.ok(stick.localToWorld(tip.clone()).distanceTo(target) < 1e-6);
    }
  }
});

test('악기 가족별 빠른 탐색과 트롬본 슬라이드 경계의 손떨림', () => {
  const groups = {};
  for (const key of INST_ORDER) (groups[parts.instrumentFamily(key)] ??= []).push(key);
  assert.deepEqual(groups.strings, ['violin','viola','cello','bass','harp']);
  assert.deepEqual(groups.winds, ['flute','piccolo','clarinet','oboe','trumpet','horn','trombone']);
  assert.deepEqual(groups.keys, ['piano','organ','celesta']);
  assert.deepEqual(groups.percussion, ['glock','marimba','timpani','drum','castanets']);
  assert.deepEqual(groups.leads, ['conductor','voice']);
  const { slidePosition } = gesture;
  for (let i = 0; i < 7; i++) assert.equal(slidePosition((i + .5) / 7), i);
  assert.equal(slidePosition(2.97 / 7, 3), 3);
  assert.equal(slidePosition(3.04 / 7, 2), 2);
  assert.equal(slidePosition(3.28 / 7, 2), 3);
  assert.equal(slidePosition(1.3, 1), 6);
  assert.equal(slidePosition(-.1, 4), 0);
});
