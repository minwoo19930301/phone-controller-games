// 큰 화면 시작과 방 시간 제한을 짧은 시간으로 줄여 검사합니다(폰·화면은 가짜 소켓).
const assert = require('assert');
const { io: client } = require('socket.io-client');
process.env.RESERVE_MS = '300';
process.env.ROOM_PLAY_LIMIT_MS = '1500';
process.env.ROOM_HARD_LIMIT_MS = '2500';
process.env.ROOM_CLOSE_WARN_MS = '500';
process.env.ROOM_RESULT_GRACE_MS = '300';
delete process.env.RENDER;
delete process.env.NODE_ENV;
const { httpServer, io } = require('../server');

// CI 러너가 느릴 때 시간 제한 알림을 기다리다 끊기지 않도록, 기다리는 상한은 넉넉하게 둡니다(최소 시간 검사는 그대로).
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const once = (s, ev, ms = 2500) =>
  new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(`timeout: ${ev}`)), ms);
    s.once(ev, (d) => { clearTimeout(t); res(d); });
  });
const until = (s, ev, pred, ms = 2500) =>
  new Promise((res, rej) => {
    const t = setTimeout(() => { s.off(ev, f); rej(new Error(`timeout: ${ev}`)); }, ms);
    function f(d) { if (pred(d)) { clearTimeout(t); s.off(ev, f); res(d); } }
    s.on(ev, f);
  });

async function main() {
  await new Promise((r) => httpServer.listen(0, r));
  const url = `http://localhost:${httpServer.address().port}`;
  const sockets = [];
  const mk = () => { const s = client(url, { transports: ['websocket'], forceNew: true }); sockets.push(s); return s; };
  async function display(game = 'tennis', extra = {}) {
    const d = mk();
    d.emit('join', { role: 'display', game, ...extra });
    const room = await once(d, 'room');
    d.starts = 0;
    d.on('start_game', () => { d.starts += 1; });
    return { d, code: room.code, room };
  }
  async function phone(code, token) {
    const p = mk();
    p.emit('join', { role: 'controller', room: code, token });
    const a = await once(p, 'assigned');
    return Object.assign(p, { slot: a.slot });
  }
  const ready = (p) => p.emit('c2d', { event: 'start_game', data: {} });

  // 오케스트라에서 자유 연습과 선곡은 준비를 유지하며 취소한 후에는 시작되지 않습니다.
  {
    const { d, code } = await display('orchestra');
    const a = await phone(code, 'orchestra-1-abcdef');
    let songInput = 0;
    d.on('nav', () => songInput++);
    d.on('pick', () => songInput++);
    a.emit('c2d', { event: 'nav', data: { dir: 1 } });
    a.emit('c2d', { event: 'pick', data: {} });
    const voted = until(d, 'ready_state', st => st.ready.length === 1);
    ready(a);
    await voted;
    assert.equal(songInput, 0);
    d.emit('d2c', { event: 'game_state', data: { phase: 'select', waiting: true } });
    const removed = until(d, 'ready_state', st => !st.ready.length);
    a.emit('c2d', { event: 'unready', data: {} });
    await removed;
    // 큰 화면 시작은 폰 준비가 없어도 됩니다(붙은 폰이 있으면 바로 시작).
    const began = once(d, 'start_game');
    d.emit('ready_go');
    await began;
    assert.equal(d.starts, 1);
    a.disconnect(); d.disconnect();
  }

  // 볼링은 폰이 전부 준비해도 큰 화면에서 한 번 더 시작해야 합니다. 폰은 큰 화면 시작을 대신 못 합니다.
  {
    const { d, code } = await display('bowling');
    const a = await phone(code, 'bowling-1-abcdef');
    const b = await phone(code, 'bowling-2-abcdef');
    const one = until(d, 'ready_state', st => st.ready.length === 1);
    ready(a);
    await one;
    const both = until(d, 'ready_state', st => st.ready.length === 2);
    ready(b);
    const status = await both;
    assert.equal(status.hostStart, true);
    assert.equal(status.startIn, 0);
    b.emit('ready_go');
    await wait(750);
    assert.equal(d.starts, 0);
    const start = once(d, 'start_game');
    d.emit('ready_go');
    await start;
    d.emit('d2c', { event: 'game_state', data: { phase: 'playing' } });
    ready(a);
    ready(b);
    d.emit('ready_go');
    await wait(120);
    assert.equal(d.starts, 1);
  }

  // Fishing opens on entry. Both the first and a late player can cast
  // independently, with no votes or display start event.
  {
    const { d, code } = await display('fishing');
    const players = [];
    for (let n = 1; n <= 2; n++) {
      const state = until(d, 'ready_state', s => s.players.length === n);
      const p = await phone(code, 'lake-player-' + n);
      players.push(p);
      assert.equal((await state).hostStart, false);
      const cast = once(d, 'cast');
      p.emit('c2d', { event: 'cast', data: { power: .5, speed: 180 } });
      assert.equal((await cast).slot, p.slot);
      d.emit('d2c', { event: 'game_state', data: { phase: 'open' } });
    }
    for (const p of players) ready(p);
    d.emit('ready_go');
    await wait(75);
    assert.equal(d.starts, 0);
    for (const p of players) p.close();
    d.close();
  }
  // All other shared lobbies require a new host action.
  for (const game of ['baseball','golf','putting','tennis','saber','pingpong','airhockey','kart','gun','rhythm','orchestra','photobooth','bowling','burger','mafia','draw','soccer','basketball','claw']) {
    const { d, code, room } = await display(game);
    assert.equal(room.game, game);
    const capacity = { rhythm: 40, orchestra: 50, claw: 14, baseball: 10, basketball: 10 }[game];
    if (capacity) assert.equal(room.max, capacity, game);
    const p = await phone(code, game + '-player-test');
    const vote = until(d, 'ready_state', s => s.ready.length === 1);
    ready(p);
    const st = await vote;
    assert.equal(st.startIn, 0);
    assert.equal(st.hostStart, true);
    if (['basketball', 'claw', 'rhythm'].includes(game)) {
      const cancel = until(d, 'ready_state', s => !s.ready.length);
      p.emit('c2d', { event: 'unready' });
      await cancel;
      const revote = until(d, 'ready_state', s => s.ready.length === 1);
      ready(p);
      await revote;
    }
    p.emit('ready_go');
    await wait(35);
    assert.equal(d.starts, 0, game);
    const go = once(d, 'start_game');
    d.emit('ready_go');
    await go;
    assert.equal(d.starts, 1, game);
    d.close();
    p.close();
  }
  // The voter set can change right before the host starts.
  {
    const { d, code } = await display('orchestra');
    const a = await phone(code, 'music-1-test');
    const vote = until(d, 'ready_state', s => s.ready.length === 1);
    ready(a);
    await vote;
    const b = await phone(code, 'music-2-test');
    await wait(65);
    assert.equal(d.starts, 0); // 폰이 늘어도 저절로 시작하지 않습니다
    const go = once(d, 'start_game');
    d.emit('ready_go');
    await go;
    assert.equal(d.starts, 1);
  }

  // 큰 화면 시작: 폰이 하나도 없으면 시작하지 않고, 폰 이름(set_name)은 명단에 실립니다.
  {
    const { d, code } = await display('soccer');
    d.emit('ready_go');
    await wait(60);
    assert.equal(d.starts, 0);
    const p = await phone(code, 'name-1-abcdef');
    const named = until(d, 'players', (x) => x.players.some((q) => q.name === '민우' && q.slotName === '1P' && q.custom));
    p.emit('set_name', { name: ' 민우<> ' });
    await named;
    // 안 보이는 글자뿐인 이름은 빈 이름, 방향 뒤집기 글자와 잘린 이모지는 지웁니다.
    p.emit('set_name', { name: '\u202Eabc\ud83d' });
    await until(d, 'players', (x) => x.players.some((q) => q.name === 'abc'));
    const cleared = until(d, 'players', (x) => x.players.some((q) => q.name === '1P' && !q.custom));
    p.emit('set_name', { name: '\u200b\u3164' });
    await cleared;
    const go = once(d, 'start_game');
    d.emit('ready_go');
    await go;
    assert.equal(d.starts, 1);
    p.close(); d.close();
  }

  // 7) 시간 제한: 판 도중에는 "이번 판 끝나면 닫힘" 만 알리고, 결과 화면이 되면 닫습니다.
  {
    const { d, code } = await display();
    const p1 = await phone(code, 'lim-1-abcdef');
    const prepared = until(d, 'ready_state', s => s.ready.length === 1);
    ready(p1);
    await prepared;
    d.emit('ready_go');
    await once(d, 'start_game');
    d.emit('d2c', { event: 'game_state', data: { phase: 'playing' } });
    const [dn, pn] = await Promise.all([once(d, 'room_closing', 6000), once(p1, 'room_closing', 6000)]);
    assert.strictEqual(dn.afterRound, true);
    assert.strictEqual(pn.afterRound, true);
    // 이때 들어온 폰도 같은 안내를 받습니다.
    const late = mk();
    const lateNotice = once(late, 'room_closing');
    late.emit('join', { role: 'controller', room: code, token: 'lim-2-abcdef' });
    assert.strictEqual((await lateNotice).afterRound, true);
    // 결과 화면은 잠깐(ROOM_RESULT_GRACE_MS) 보여 준 뒤 닫습니다.
    const grace = until(d, 'room_closing', (n) => n.ms > 0);
    const expired = Promise.all([once(d, 'room_expired'), once(p1, 'room_expired')]);
    const tOver = Date.now();
    d.emit('d2c', { event: 'game_state', data: { phase: 'over' } });
    assert.strictEqual((await grace).ms, 300);
    const [de] = await expired;
    assert.ok(Date.now() - tOver >= 250, '결과 화면을 잠깐은 보여 줘야 함');
    assert.strictEqual(de.minutes, 1);
    // 닫힌 방으로 폰이 다시 오면 닫혔다고 알려 줍니다.
    const again = mk();
    again.emit('join', { role: 'controller', room: code, token: 'lim-3-abcdef' });
    await once(again, 'room_expired');
    // 큰 화면이 같은 코드로 새로고침하면 새 코드의 새 방을 받습니다.
    const d2 = mk();
    d2.emit('join', { role: 'display', game: 'tennis', room: code });
    const r2 = await once(d2, 'room');
    assert.notStrictEqual(r2.code, code);
    assert.strictEqual(r2.fresh, true);
  }

  // 8) 끝나지 않는 판은 hardMs 에 경고(ms) 뒤 닫습니다. 큰 화면 Enter 로 폰 없이 시작한 판도 셉니다.
  {
    const { d, code } = await display();
    const t0 = Date.now();
    d.emit('d2c', { event: 'game_state', data: { phase: 'playing' } });
    await until(d, 'room_closing', (n) => n.afterRound === true, 6000);
    const warn = await until(d, 'room_closing', (n) => n.ms > 0, 5000);
    assert.strictEqual(warn.ms, 500);
    assert.ok(Date.now() - t0 >= 2400, '경고는 hardMs 에');
    await once(d, 'room_expired', 4000);
    assert.ok(Date.now() - t0 >= 2900, '경고 시간 뒤에 닫아야 함');
    const load = await (await fetch(url + '/api/load')).json();
    assert.ok(typeof load.activeRooms === 'number');
    assert.ok(!require('../server').rooms.has(code), '닫힌 방은 지워져야 함');
  }

  // 9) 큰 화면 limitSec(운영 아닐 때만): 1초로 줄이면 대기실에서 그 시간이 지나면 바로 닫힙니다.
  {
    const { d, code } = await display('tennis', { limitSec: 1 });
    const p1 = await phone(code, 'ov-1-abcdef');
    const prepared = until(d, 'ready_state', s => s.ready.length === 1);
    ready(p1);
    await prepared;
    d.emit('ready_go');
    await once(d, 'start_game');
    d.emit('d2c', { event: 'game_state', data: { phase: 'playing' } });
    await wait(200);
    d.emit('d2c', { event: 'game_state', data: { phase: 'lobby' } });
    const t0 = Date.now();
    await once(d, 'room_expired', 1500);
    assert.ok(Date.now() - t0 > 500 && Date.now() - t0 < 1200, '1초 제한이 쉬는 화면에서 닫혀야 함');
    // 닫힌 뒤에는 그 방 폰의 입력이 어디에도 가지 않습니다.
    let leaked = false;
    d.on('swing', () => { leaked = true; });
    p1.emit('c2d', { event: 'swing', data: {} });
    await wait(150);
    assert.ok(!leaked);
  }

  // 10) 시간이 지나도 판 안의 넘어감(사진관 확인 → 꾸미기)은 막지 않고, 판 도중 큰 화면이 다시 붙어도 방은 그대로입니다.
  {
    const { d, code } = await display('photobooth');
    const p1 = await phone(code, 'pb-1-abcdef');
    d.emit('d2c', { event: 'game_state', data: { phase: 'shoot' } });
    await once(p1, 'game_state');
    await until(d, 'room_closing', (n) => n.afterRound === true, 6000);
    let gone = false;
    d.on('room_expired', () => { gone = true; });
    // 실제 사진관은 확인 단계에 waiting:true 를 같이 보냅니다.
    d.emit('d2c', { event: 'game_state', data: { phase: 'review', waiting: true } });
    await once(p1, 'game_state');
    const prepared = until(d, 'ready_state', s => s.ready.length === 1);
    ready(p1);
    await prepared;
    d.emit('ready_go');
    await once(d, 'start_game', 1000);
    // 같은 코드로 큰 화면이 다시 붙음(소켓 재접속·새로고침): 코드 유지, 바로 닫지 않음
    const d2 = mk();
    d2.emit('join', { role: 'display', game: 'photobooth', room: code });
    const r2 = await once(d2, 'room');
    assert.strictEqual(r2.code, code, '판 도중 다시 붙은 화면은 같은 방이어야 함');
    let gone2 = false;
    d2.on('room_expired', () => { gone2 = true; });
    p1.on('room_expired', () => { gone2 = true; });
    await wait(200);
    assert.ok(!gone && !gone2, '판 도중에는 닫으면 안 됨');
    // 그 화면이 대기실 상태를 보내면 그때 닫습니다.
    const closed = once(d2, 'room_expired');
    d2.emit('d2c', { event: 'game_state', data: { phase: 'lobby' } });
    await closed;
  }

  // 끝 자리까지 모두 구분되고 개인 메시지가 그 폰에만 전송되는지 확인합니다.
  for (const [game, max] of [['gun', 10], ['rhythm', 40], ['orchestra', 50]]) {
    const { d, code, room } = await display(game);
    assert.equal(room.max, max);
    const ps = [];
    const roster = until(d, 'players', (x) => x.players.length === max);
    for (let i = 1; i <= max; i++) ps.push(await phone(code, game + '-capacity-' + i));
    const players = (await roster).players;
    assert.deepStrictEqual(ps.map(p => p.slot), Array.from({length: max}, (_, i) => i + 1));
    assert.equal(new Set(players.map(p => p.color)).size, max);
    assert.ok(players.every(p => p.name === p.slot + 'P' && /^#[a-f0-9]{6}$/i.test(p.color)));
    if (max >= 30) {
      // 여러 폰에서 이름과 준비가 한꺼번에 들어와도 첫 폰부터 마지막 폰까지
      // 같은 최종 명단을 받고, 취소한 표가 다음 묶음에서 되살아나지 않습니다.
      const named = [...ps, d].map(s=>until(s, 'players', r => r.players.length === max &&
        r.players.every(p=>p.name === '선수' + p.slot)));
      const voted = [...ps, d].map(s=>until(s, 'ready_state', r=>r.ready.length === max));
      for (const p of ps) {
        p.emit('set_name', { name: '선수'+p.slot });
        ready(p);
      }
      await Promise.all([...named, ...voted]);
      const unvoted = [...ps, d].map(s=>until(s, 'ready_state', r=>
        r.ready.length === max-1 && !r.ready.includes(max)));
      ps.at(-1).emit('c2d', { event:'unready', data:{} });
      await Promise.all(unvoted);
      assert.equal(d.starts, 0, 'joining and voting must not advance the game');
    }
    let wrong = false;
    for (const p of ps.slice(0, -1)) p.on('cue', () => { wrong = true; });
    const got = once(ps[max - 1], 'cue');
    d.emit('d2c', { event: 'cue', slot: max, data: { x: 1 } });
    assert.strictEqual((await got).x, 1);
    const extra = mk();
    extra.emit('join', { role: 'controller', room: code, token: game + '-extra-abcdef' });
    assert.strictEqual((await once(extra, 'room_full')).max, max);
    await wait(100);
    assert.ok(!wrong, game + ' personal cue');
    for (const p of [...ps, extra, d]) p.close();
  }

  sockets.forEach((s) => s.close());
  io.close();
  httpServer.close();
  console.log('ok: 폰 준비·큰 화면 시작·방 시간 제한 검사 통과');
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
