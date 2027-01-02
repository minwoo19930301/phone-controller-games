// 틀린 그림 찾기 순수 규칙 테스트: node --test scripts/test-spot.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import {
  HEARTS, COOLDOWN_MS, MAX_PLAYERS, quant, dequant, cleanName, neonPalette, slotColor, minPaletteDistance,
  hitTest, splitStage, diffCfg, createRound, mark, checkEnd, rankPlayers, pickScenes, hintFor, foundCount, ensurePlayer, nextScenes, botAim
} from '../public/spot/logic.mjs';

const scene = { id: 't', w: 1600, h: 1067, diffs: [{ id: 1, x: 0.3, y: 0.4, r: 0.03 }, { id: 2, x: 0.7, y: 0.6, r: 0.03 }, { id: 3, x: 0.72, y: 0.62, r: 0.03 }] };
const mk = (o = {}) => createRound(scene, { durationMs: 60000, startAt: 1000, ...o });

test('quant/dequant round trip and clamp', () => {
  assert.equal(quant(0), 0); assert.equal(quant(1), 1023); assert.equal(quant(-3), 0); assert.equal(quant(9), 1023);
  assert.ok(Math.abs(dequant(quant(0.4321)) - 0.4321) < 0.001);
  assert.equal(quant(NaN), 0);
});

test('cleanName trims, limits to 10 chars, strips markup', () => {
  assert.equal(cleanName('  민우  '), '민우');
  assert.ok(!/[<>&]/.test(cleanName('<script>&')));
  assert.equal(Array.from(cleanName('가나다라마바사아자차카타')).length, 10);
  assert.equal(cleanName('', '7P'), '7P');
  assert.equal(cleanName('😀😀😀😀😀😀😀😀😀😀😀😀').length, 20);
});

test('palette: 50 distinct valid colors', () => {
  const p = neonPalette(50);
  assert.equal(p.length, 50);
  assert.equal(new Set(p).size, 50);
  for (const c of p) assert.match(c, /^#[0-9a-f]{6}$/);
  assert.ok(minPaletteDistance(50) > 10, 'min Lab distance ' + minPaletteDistance(50));
  assert.equal(slotColor(1), p[0]); assert.equal(slotColor(50), p[49]); assert.equal(slotColor(99), p[49]);
});

test('hitTest uses aspect-corrected distance and radius tolerance', () => {
  const a = 1067 / 1600;
  const hard = diffCfg('hard'), easy = diffCfg('easy');
  assert.equal(hitTest(scene.diffs, null, 0.3, 0.4, a, hard), 0);
  assert.equal(hitTest(scene.diffs, null, 0.3 + 0.029, 0.4, a, hard), 0);
  assert.equal(hitTest(scene.diffs, null, 0.3 + 0.05, 0.4, a, hard), -1);
  assert.equal(hitTest(scene.diffs, null, 0.3 + 0.05, 0.4, a, easy), 0);
  // 세로는 비율을 곱해 가로와 같은 단위: dy 0.04 -> 0.027
  assert.equal(hitTest(scene.diffs, null, 0.3, 0.44, a, hard), 0);
  assert.equal(hitTest(scene.diffs, null, 0.3, 0.5, a, hard), -1);
});

test('elliptical regions: long thin objects are hit along their length only', () => {
  const a = 2 / 3, hard = diffCfg('hard');
  const diffs = [{ id: 1, x: 0.5, y: 0.5, rx: 0.1, ry: 0.02 }];
  assert.equal(hitTest(diffs, null, 0.58, 0.5, a, hard), 0);
  assert.equal(hitTest(diffs, null, 0.5, 0.5 + 0.05 / a, a, hard), -1);
  assert.equal(hitTest(diffs, null, 0.5, 0.5 + 0.015 / a, a, hard), 0);
});

test('overlapping regions prefer the unfound one', () => {
  const a = 1067 / 1600;
  const found = [null, { slot: 1 }, null];
  assert.equal(hitTest(scene.diffs, found, 0.71, 0.61, a, diffCfg('hard')), 2);
});

test('a repeat press on the solved object cannot score a neighbour through easy-mode tolerance', () => {
  const diffs = [{ x: 0.25, y: 0.5, r: 0.05 }, { x: 0.36, y: 0.5, r: 0.05 }];
  const r = createRound({ id: 'shelf', diffs }, { level: 'easy' });
  assert.equal(mark(r, 1, 0.25 / 2, 0.5, 0).kind, 'hit');
  const repeat = mark(r, 2, 0.5 + 0.29 / 2, 0.5, 0);
  assert.equal(repeat.kind, 'dup');
  assert.equal(repeat.p.score, 0);
  assert.equal(foundCount(r), 1);
  // 양쪽 모두 여유 범위에만 닿은 경우에는 기존처럼 미발견 쪽을 인정합니다.
  assert.equal(mark(r, 2, 0.305 / 2, 0.5, COOLDOWN_MS).idx, 1);
});

test('splitStage maps both pictures to the same coords', () => {
  const l = splitStage(0.15, 0.4), r = splitStage(0.65, 0.4);
  assert.equal(l.pic, 0); assert.equal(r.pic, 1);
  assert.ok(Math.abs(l.nx - 0.3) < 1e-9 && Math.abs(r.nx - 0.3) < 1e-9);
  assert.equal(splitStage(0.5, 0.1).pic, 1);
});

test('mark: first finder scores, later finder gets nothing and loses no heart', () => {
  const r = mk();
  const x = 0.3 / 2, y = 0.4; // A 사진의 0.3
  const a = mark(r, 1, x, y, 2000);
  assert.equal(a.kind, 'hit'); assert.ok(a.points > 100 && a.points <= 150);
  const b = mark(r, 2, 0.5 + 0.3 / 2, y, 2000); // B 사진에서 같은 곳
  assert.equal(b.kind, 'dup'); assert.equal(r.players.get(2).score, 0); assert.equal(r.players.get(2).hearts, HEARTS);
  assert.equal(foundCount(r), 1);
});

test('time bonus shrinks as time runs out', () => {
  const r1 = mk(), r2 = mk();
  const early = mark(r1, 1, 0.15, 0.4, 1000).points;
  const late = mark(r2, 1, 0.15, 0.4, 60900).points;
  assert.ok(early > late && late >= 100);
});

test('miss breaks a heart, 3 misses grey the player out until the next scene', () => {
  const r = mk();
  let t = 2000;
  for (let i = 0; i < 3; i++) { const m = mark(r, 5, 0.9, 0.9, t); assert.equal(m.kind, 'miss'); t += COOLDOWN_MS; }
  const p = r.players.get(5);
  assert.equal(p.hearts, 0); assert.ok(p.dead);
  assert.equal(mark(r, 5, 0.15, 0.4, t + 1).kind, 'dead');
  const r2 = mk(); // 다음 장면: 새로 3개
  assert.equal(ensurePlayer(r2, 5).hearts, HEARTS);
});

test('cooldown blocks quick repeat presses and does not cost a heart', () => {
  const r = mk();
  assert.equal(mark(r, 1, 0.9, 0.9, 2000).kind, 'miss');
  assert.equal(mark(r, 1, 0.9, 0.9, 2000 + COOLDOWN_MS - 1).kind, 'cooldown');
  assert.equal(r.players.get(1).hearts, HEARTS - 1);
  assert.equal(mark(r, 1, 0.9, 0.9, 2000 + COOLDOWN_MS).kind, 'miss');
});

test('no marking before start or after the round ended', () => {
  const r = mk();
  assert.equal(mark(r, 1, 0.15, 0.4, 500).kind, 'early');
  checkEnd(r, 1000 + 60000);
  assert.equal(mark(r, 1, 0.15, 0.4, 62000).kind, 'over');
});

test('round ends: all found / time up / everybody dead', () => {
  const r = mk();
  mark(r, 1, 0.15, 0.4, 2000); mark(r, 2, 0.5 + 0.35, 0.6, 2000); mark(r, 3, 0.5 + 0.36, 0.62, 2000);
  assert.equal(foundCount(r), 3);
  assert.equal(checkEnd(r, 2100), 'all');
  const t = mk();
  assert.equal(checkEnd(t, 30000), null);
  assert.equal(checkEnd(t, 61000), 'time');
  const d = mk();
  let at = 2000;
  for (let i = 0; i < 3; i++) { mark(d, 1, 0.95, 0.95, at); mark(d, 2, 0.95, 0.95, at); at += COOLDOWN_MS; }
  assert.equal(checkEnd(d, at, [1, 2]), 'dead');
  const d2 = mk(); mark(d2, 1, 0.95, 0.95, 2000);
  assert.equal(checkEnd(d2, 2100, [1, 2]), null); // 2번은 아직 살아 있음
});

test('rankPlayers: score, then found, ties share rank', () => {
  const out = rankPlayers([{ slot: 1, score: 100, found: 1 }, { slot: 2, score: 250, found: 2 }, { slot: 3, score: 100, found: 1 }, { slot: 4, score: 0, found: 0 }]);
  assert.deepEqual(out.map((p) => [p.slot, p.rank]), [[2, 1], [1, 2], [3, 2], [4, 4]]);
});

test('pickScenes picks unique scenes', () => {
  const list = Array.from({ length: 8 }, (_, i) => ({ id: 's' + i }));
  const p = pickScenes(list, 5);
  assert.equal(p.length, 5); assert.equal(new Set(p.map((s) => s.id)).size, 5);
  assert.equal(pickScenes(list, 50).length, 8);
});

test('hintFor points near an unfound difference only', () => {
  const r = mk();
  mark(r, 1, 0.15, 0.4, 2000);
  for (let i = 0; i < 30; i++) { const h = hintFor(r); assert.ok(h.idx === 1 || h.idx === 2); }
  mark(r, 1, 0.5 + 0.35, 0.6, 2800); mark(r, 1, 0.5 + 0.36, 0.62, 3600);
  assert.equal(hintFor(r), null);
});

test('settings: 50 players max', () => { assert.equal(MAX_PLAYERS, 50); });

const { scenes } = JSON.parse(fs.readFileSync(new URL('../public/spot/scenes/manifest.json', import.meta.url)));
const gallery = scenes.filter(s => s.gallery);

test('bot aim stays finite and on target for both gallery ellipses and classic photos', () => {
  for (const s of scenes) {
    const aspect = s.h / s.w;
    for (const [i, d] of s.diffs.entries()) {
      for (const value of [0, 0.999]) {
        const { x, y } = botAim(d, aspect, () => value);
        assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1, s.id);
        const { pic, nx, ny } = splitStage(x, y);
        assert.equal(pic, value < 0.5 ? 0 : 1);
        assert.equal(hitTest(s.diffs, null, nx, ny, aspect, diffCfg('hard')), i, s.id);
      }
    }
  }
});

test('gallery artworks, layouts and titles are unique in every language', () => {
  for (const field of ['title', 'titleEn', 'titleJa', 'titleZh']) {
    const titles = gallery.map(s => s[field].normalize('NFKC').toLowerCase().replace(/\s/g, ''));
    assert.ok(titles.every(Boolean));
    assert.equal(new Set(titles).size, gallery.length, field);
  }
  const hashes = gallery.map(s => {
    const image = fs.readFileSync(new URL(`../public/spot/scenes/gallery/${s.id}.jpg`, import.meta.url));
    return createHash('sha256').update(image).digest('hex');
  });
  assert.equal(new Set(hashes).size, gallery.length);
  const layouts = gallery.map(s => JSON.stringify(s.diffs.map(({ x, y }) => [x, y]).sort()));
  assert.equal(new Set(layouts).size, gallery.length);
  const edits = gallery.map(s => JSON.stringify(s.diffs.map(d => d.from || d.shift || 'mirror')));
  assert.equal(new Set(edits).size, gallery.length);
});

test('gallery details remain distinct inside their outlines even when easy-mode hit areas overlap', () => {
  for (const s of gallery) {
    const { diffs, aspect, found } = createRound(s);
    for (const [i, d] of diffs.entries()) {
      found[i] = { slot: 1 };
      for (let j = 0; j < 24; j++) {
        const theta = j * Math.PI / 12;
        const x = d.x + Math.cos(theta) * d.rx * 0.95;
        const y = d.y + Math.sin(theta) * d.ry * 0.95 / aspect;
        for (const pic of [0, 1]) {
          const { nx, ny } = splitStage(dequant(quant((x + pic) / 2)), dequant(quant(y)));
          for (const level of ['easy', 'normal', 'hard']) {
            assert.equal(hitTest(diffs, found, nx, ny, aspect, diffCfg(level)), i, `${s.id} #${d.id} ${level}`);
          }
        }
      }
      found[i] = null;
    }
  }
});

test('12 photo pairs and 100 gallery levels have unique IDs, assets and valid regions', () => {
  assert.equal(scenes.length, 112);
  assert.equal(new Set(scenes.map(s => s.id)).size, 112);
  assert.equal(scenes.filter(s => s.gallery).length, 100);
  for (const s of scenes) {
    assert.ok(s.diffs.length >= 6 && s.diffs.length <= 12, s.id);
    for (const d of s.diffs) assert.ok(d.x >= 0 && d.x <= 1 && d.y >= 0 && d.y <= 1 && d.rx > 0.005 && d.rx < 0.2 && d.ry > 0.005 && d.ry < 0.2, s.id);
    if (s.gallery) {
      assert.ok(fs.existsSync(new URL(`../public/spot/scenes/gallery/${s.id}.jpg`, import.meta.url)));
      assert.ok(s.title && s.titleEn && s.titleJa && s.titleZh, s.id);
      const aspect = s.h / s.w;
      for (const d of s.diffs) {
        for (const [x, y] of [[d.x, d.y], d.from || [d.x, d.y]]) {
          assert.ok(x > d.rx && x < 1 - d.rx && y > d.ry / aspect && y < 1 - d.ry / aspect, s.id);
        }
        if (d.shift) assert.ok(!d.from && Math.hypot(...d.shift) < 0.52, s.id);
      }
      continue;
    }
    assert.ok(fs.existsSync(new URL(`../public/spot/scenes/${s.id}/a.jpg`, import.meta.url)));
    assert.ok(fs.existsSync(new URL(`../public/spot/scenes/${s.id}/b.jpg`, import.meta.url)));
  }
});

test('every new level can be cleared from either side with quantized phone input', () => {
  for (const s of scenes.filter(s => s.gallery)) for (const pic of [0, 1]) {
    const round = createRound(s);
    for (const [i, d] of s.diffs.entries()) {
      const hit = mark(round, 1, dequant(quant((d.x + pic) / 2)), dequant(quant(d.y)), i * COOLDOWN_MS);
      assert.equal(hit.idx, i, s.id);
      assert.equal(hit.kind, 'hit', s.id);
    }
    assert.equal(checkEnd(round, 9000), 'all');
  }
});

test('collection selection gives priority to unseen scenes between games', () => {
  for (const [collection, size] of [['all', 112], ['art', 100], ['photo', 12]]) {
    const history = [];
    while (history.length < size) {
      const batch = nextScenes(scenes, 8, collection, history).map(s => s.id);
      assert.equal(new Set(batch).size, 8);
      history.push(...batch);
    }
    assert.equal(new Set(history.slice(0, size)).size, size);
    if (collection !== 'all') {
      assert.ok(history.every(id => Boolean(scenes.find(s => s.id === id).gallery) === (collection === 'art')));
    }
  }
});

test('50 players cannot claim two nearby answers by pressing the same point on the two pictures', () => {
  let overlaps = 0;
  for (const s of scenes) {
    for (let i = 0; i < s.diffs.length; i++) for (const b of s.diffs.slice(i + 1)) {
      const a = s.diffs[i], x = (a.x + b.x)/2, y = (a.y + b.y)/2;
      const r = createRound(s, { level: 'easy' });
      const press = slot => mark(r, slot, dequant(quant((x + (slot % 2))/2)), dequant(quant(y)), 500);
      if (press(1).kind !== 'hit') continue;
      if (hitTest(r.diffs, r.found, x, y, r.aspect, r.cfg) !== r.found.findIndex(Boolean)) overlaps++;
      for (let slot = 2; slot <= MAX_PLAYERS; slot++) {
        const result = press(slot);
        assert.equal(result.kind, 'dup', s.id);
        assert.equal(result.p.hearts, HEARTS);
        assert.equal(result.p.score, 0);
      }
      assert.equal(foundCount(r), 1, s.id);
    }
  }
  assert.ok(overlaps > 100);
});

test('deadline blocks a mark even when it arrives before the frame that ends the round', () => {
  const r = mk();
  for (const t of [61000, 61001]) {
    assert.equal(mark(r, 1, .15, .4, t).kind, 'over');
    assert.equal(mark(r, 2, .94, .84, t).kind, 'over');
  }
  assert.equal(foundCount(r), 0);
  assert.equal(r.misses, 0);
});

// Exercise the actual host and phone event handlers with the real scene list.
// Replace only browser APIs and rendering. Advance the clock between presses.
test('14 eight-scene games cover 112 levels; reconnects, scores and stale inputs stay in the right scene', async t => {
  const { default: vm } = await import('node:vm');
  const { EventEmitter } = await import('node:events');
  const L = await import('../public/spot/logic.mjs');
  const noop = () => {};
  function setup() {
    const socket = new EventEmitter();
    socket.connected = true;
    socket.volatile = socket;
    const nodes = new Map(), events = new Map(), intervals = new Map();
    const el = id => {
      if (!nodes.has(id)) nodes.set(id, {
        children: [], style: { setProperty: noop }, dataset: {}, addEventListener: (event, fn) => events.set(id + event, fn),
        classList: { toggle: noop, add: noop, remove: noop, contains: () => false },
        querySelector: el, getContext: noop
      });
      return nodes.get(id);
    };
    const env = {
      ...L, L, el, socket, console, URLSearchParams, location: { search: '?room=TEST' },
      dispatch: (id, event, payload) => events.get(id + event)(payload),
      io: () => socket, performance: { now: () => 1000 }, innerWidth: 1280, innerHeight: 720,
      document: { documentElement: el('root'), getElementById: el, querySelectorAll: () => [],
        addEventListener: noop, fonts: { load: noop } }, isSecureContext: true,
      setTimeout: noop, clearTimeout: noop, setInterval: (fn, ms) => intervals.set(ms, fn), tick: ms => intervals.get(ms)(),
      addEventListener: noop, requestAnimationFrame: noop,
      mountSwitcher: noop, tr: (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => vars?.[k] ?? m), lang: () => 'ko',
      createPhoneSettings: () => ({ attach: noop, mount: noop, bindReady: noop }),
      fields: { difficulty: noop, choice: noop }, DIFF_LABEL: { easy: '쉬움' },
      createSettings: () => ({ attach: noop, mount: noop, lock: noop, forState: noop,
        difficulty: () => 'easy', get: k => ({ collection: 'all', rounds: '8', time: '60' })[k] }),
      pictureLayout: () => ({ w: 1280, h: 430 }), audio: noop, sfx: new Proxy({}, { get: () => noop }),
      fetch: async () => ({ json: async () => ({ scenes }) }), drawPictures: noop,
      Image: class { set src(url) { this.onload(); } }
    };
    env.window = env;
    return env;
  }
  const code = file => fs.readFileSync(new URL('../public/' + file, import.meta.url), 'utf8').replace(/^import .*$/gm, '');
  const host = setup(), phone = setup();
  await vm.runInNewContext('(async()=>{\n' + code('spot/game.js') + `
    window.state = buildState;
    window.begin = () => { simNow = game.round.startAt; startRoundNow(); };
    window.advance = () => { simNow += L.COOLDOWN_MS; };
    window.next = nextScene;
  })()`, host);
  vm.runInNewContext(code('play/spot/controller.js'), phone);
  const tv = host.__spot, mobile = phone.__spotPhone;
  const players = Array.from({ length: 50 }, (_, i) => ({ slot: i + 1, connected: true }));
  host.socket.emit('players', { players });
  phone.socket.emit('assigned', { game: 'spot', slot: 1 });
  let packet;
  phone.socket.on('c2d', o => { if (o.event === 'mark') packet = { slot: 1, ...o.data }; });
  host.socket.on('d2c', o => { if (o.event === 'fb' && o.slot === 1) phone.socket.emit('fb', o.data); });
  const seen = new Set(), turns = new Set();
  for (let run = 0; run < 14; run++) {
    await Promise.all([tv.startGame(), tv.startGame()]);
    await new Promise(resolve => setImmediate(resolve));
    let total = 0;
    for (let i = 0; i < 8; i++) {
      const r = tv.game.round;
      assert.equal(tv.game.sub, 'intro');
      assert.equal(tv.game.idx, i);
      assert.ok(!seen.has(r.sceneId));
      assert.ok(!turns.has(r.turn));
      seen.add(r.sceneId); turns.add(r.turn);
      host.begin();
      phone.socket.emit('game_state', host.state());
      assert.equal(mobile.hearts, 3);
      assert.equal(phone.el('score').textContent, total.toLocaleString());
      const first = r.diffs[0];
      if (packet) {
        host.socket.emit('mark', packet);
        phone.socket.emit('fb', { turn: packet.turn, k: 'dead', h: 0, s: 12345, f: 0 });
        assert.equal(mobile.hearts, 3);
        assert.equal(r.misses + foundCount(r), 0);
      }
      mobile.cur.x = first.x / 2; mobile.cur.y = first.y;
      mobile.doMark();
      assert.equal(packet.turn, r.turn);
      host.socket.emit('mark', packet);
      for (let slot = 2; slot <= 50; slot++) host.socket.emit('mark', { ...packet, slot });
      assert.equal(foundCount(r), 1);
      assert.equal(r.dups, 49);
      assert.equal(tv.effects.filter(f => f.k === 'dup').length, 1);
      if (!run && !i) {
        for (let j = 0; j < 3; j++) { host.advance(); host.socket.emit('mark', { slot: 1, turn: r.turn, x: 0, y: 0 }); }
        assert.equal(mobile.hearts, 0);
        phone.socket.emit('disconnect');
        phone.socket.emit('display_status', { connected: true });
        phone.socket.emit('game_state', host.state());
        assert.equal(phone.el('btnMark').disabled, true);
      }
      for (const d of r.diffs.slice(1)) {
        host.advance();
        host.socket.emit('mark', { slot: 2, turn: r.turn, x: quant(.5 + d.x/2), y: quant(d.y) });
      }
      assert.equal(tv.game.sub, 'reveal');
      total += r.players.get(1).score;
      assert.equal(host.state().stats[1].s, total);
      assert.equal(host.state().stats[2].s, tv.ranking().find(x => x.slot === 2).score);
      await host.next();
    }
    tv.showResults();
    assert.equal(tv.game.phase, 'over');
    phone.socket.emit('game_state', host.state());
  }
  assert.equal(seen.size, 112);

  await t.test('a phone joining after the final result packet still sees its own rank and score', () => {
    const returning = setup();
    vm.runInNewContext(code('play/spot/controller.js'), returning);
    returning.socket.emit('assigned', { game: 'spot', slot: 1 });
    returning.socket.emit('game_state', host.state());
    const p = tv.game.results.find(p => p.slot === 1);
    assert.equal(returning.el('waitT').textContent, p.rank + '위 · ' + p.score + '점');
    assert.equal(returning.el('waitB').textContent, p.found + '개 찾았어요');
  });

  await tv.startGame();
  await new Promise(resolve => setImmediate(resolve));
  await t.test('an old aim packet cannot replace the new cursor', () => {
    const p = tv.roster.get(1), aiming = setup();
    vm.runInNewContext(code('play/spot/controller.js'), aiming);
    aiming.socket.emit('assigned', { game: 'spot', slot: 1 });
    aiming.socket.emit('game_state', host.state());
    aiming.socket.on('c2d', o => { if (o.event === 'aim') host.socket.emit('aim', { slot: 1, ...o.data }); });
    aiming.__spotPhone.cur.x = 530 / L.QMAX;
    aiming.__spotPhone.cur.y = 550 / L.QMAX;
    aiming.tick(50);
    host.socket.emit('aim', { slot: 1, turn: packet.turn, x: 1, y: 2 });
    assert.deepEqual([quant(p.tx), quant(p.ty)], [530, 550]);
  });
  await t.test('the first press after centering cannot use a previous sensor sample', () => {
    mobile.onOrientation({ alpha: 0, beta: 0, gamma: 0, timeStamp: 700 });
    mobile.captureBasis(true);
    mobile.onOrientation({ alpha: 25, beta: 0, gamma: 0, timeStamp: 800 });
    assert.ok(mobile.cur.x < .4);
    phone.socket.emit('game_state', host.state());
    assert.equal(mobile.cur.x, .5);
    host.begin();
    phone.socket.emit('game_state', host.state());
    mobile.doMark();
    assert.equal(packet.x, quant(.5));
  });
  await t.test('only the finger that started a drag may steer, and loss of capture cancels it', () => {
    phone.dispatch('btnMode', 'click');
    assert.ok(mobile.usePad);
    const point = (event, pointerId, clientX) => phone.dispatch('pad', event, { pointerId, clientX, clientY: 50 });
    point('pointerdown', 1, 100);
    point('pointerdown', 2, 250);
    point('pointerup', 2, 250);
    point('pointermove', 1, 110);
    const at = mobile.cur.x;
    assert.ok(at > .5 && at < .55);
    point('lostpointercapture', 1, 110);
    point('pointermove', 1, 200);
    assert.equal(mobile.cur.x, at);
  });
});
