// 모두 준비 카운트다운과 방 시간 제한을 짧은 시간으로 줄여 검사합니다(폰·화면은 가짜 소켓).
const assert = require('assert');
const { io: client } = require('socket.io-client');
process.env.RESERVE_MS = '300';
process.env.READY_COUNTDOWN_MS = '600';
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

  // 볼링은 폰이 전부 준비해도 큰 화면에서 한 번 더 시작해야 합니다.
  {
    const { d, code } = await display('bowling');
    const a = await phone(code, 'bowling-1-abcdef');
    const b = await phone(code, 'bowling-2-abcdef');
    const one = until(d, 'ready_state', st => st.ready.length === 1);
    ready(a);
    await one;
    d.emit('ready_go');
    await wait(90);
    assert.equal(d.starts, 0);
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
    d.emit('ready_go');
    await start;
    d.emit('d2c', { event: 'game_state', data: { phase: 'playing' } });
    ready(a);
    ready(b);
    d.emit('ready_go');
    await wait(120);
    assert.equal(d.starts, 1);
  }

  // 1) 한 명만 있어도 바로 시작하지 않고 카운트다운 뒤 한 번 시작합니다.
  {
    const { d, code } = await display();
    const p1 = await phone(code, 'cd-1-abcdef');
    const st = until(d, 'ready_state', (s) => s.startIn > 0);
    const pst = until(p1, 'ready_state', (s) => s.startIn > 0);
    ready(p1);
    const [s1, ps1] = await Promise.all([st, pst]);
    assert.ok(s1.startIn > 400 && s1.startIn <= 600, `startIn=${s1.startIn}`);
    assert.strictEqual(s1.startTotal, 600);
    assert.deepStrictEqual(ps1.ready, [1], '폰도 카운트다운을 받아야 함');
    await wait(300);
    assert.strictEqual(d.starts, 0, '카운트다운 전에 시작하면 안 됨');
    ready(p1); // 같은 사람이 또 눌러도 다시 세지 않음
    await wait(450);
    assert.strictEqual(d.starts, 1, '카운트다운이 끝나면 한 번 시작');
    await wait(300);
    assert.strictEqual(d.starts, 1, '두 번 시작하면 안 됨');
  }

  // 2) 카운트다운 중 새 폰이 들어오면 멈추고, 그 사람까지 준비하면 처음부터 다시 셉니다.
  {
    const { d, code } = await display();
    const p1 = await phone(code, 'nc-1-abcdef');
    ready(p1);
    await until(d, 'ready_state', (s) => s.startIn > 0);
    await wait(300);
    const cancelled = until(d, 'ready_state', (s) => s.need === 2 && s.startIn === 0);
    const p2 = await phone(code, 'nc-2-abcdef');
    const cst = await cancelled;
    assert.deepStrictEqual(cst.ready, [1], '먼저 누른 사람의 준비는 남아 있어야 함');
    await wait(500);
    assert.strictEqual(d.starts, 0, '새 사람이 들어오면 카운트다운이 멈춰야 함');
    const t0 = Date.now();
    const restarted = until(d, 'ready_state', (s) => s.ready.length === 2 && s.startIn > 0);
    ready(p2);
    assert.ok((await restarted).startIn > 400, '처음부터 다시 세야 함');
    await once(d, 'start_game');
    assert.ok(Date.now() - t0 >= 550, '두 번째 카운트다운도 끝까지 기다려야 함');
    await wait(200);
    assert.strictEqual(d.starts, 1);
  }

  // 3) 준비한 유일한 폰이 아주 나가면 카운트다운이 멈춥니다(잠깐 끊긴 동안은 계속).
  {
    const { d, code } = await display();
    const p1 = await phone(code, 'lv-1-abcdef');
    const p2 = await phone(code, 'lv-2-abcdef');
    ready(p1);
    ready(p2);
    await until(d, 'ready_state', (s) => s.startIn > 0);
    p2.disconnect(); // 자리는 RESERVE_MS 동안 잡아 둠 → 준비 그대로, 카운트다운도 그대로
    await once(d, 'start_game', 1000);
    assert.strictEqual(d.starts, 1, '잠깐 끊긴 준비 완료 폰 때문에 멈추면 안 됨');

    const { d: d2, code: code2 } = await display();
    const q1 = await phone(code2, 'lv-3-abcdef');
    ready(q1);
    await until(d2, 'ready_state', (s) => s.startIn > 0);
    q1.disconnect();
    await until(d2, 'ready_state', (s) => s.need === 0 && s.startIn === 0, 1000);
    await wait(500);
    assert.strictEqual(d2.starts, 0, '아무도 없으면 시작하면 안 됨');
  }

  // 4) 카운트다운 중 화면이 먼저 경기를 시작하면(playing) 뒤늦은 start_game 은 없습니다.
  {
    const { d, code } = await display();
    const p1 = await phone(code, 'pl-1-abcdef');
    ready(p1);
    await until(d, 'ready_state', (s) => s.startIn > 0);
    const cleared = until(d, 'ready_state', (s) => s.startIn === 0 && s.ready.length === 0);
    d.emit('d2c', { event: 'game_state', data: { phase: 'playing' } });
    await cleared;
    await wait(800);
    assert.strictEqual(d.starts, 0, '이미 시작한 경기에 start_game 을 또 보내면 안 됨');
  }

  // 5) 큰 화면 Enter(ready_go)는 카운트다운을 건너뛰고 같은 길로 한 번만 시작합니다. 카운트다운이 없을 때는 무시합니다.
  {
    const { d, code } = await display();
    d.emit('ready_go');
    await wait(100);
    assert.strictEqual(d.starts, 0, '준비가 없으면 ready_go 는 아무것도 안 함');
    const p1 = await phone(code, 'go-1-abcdef');
    ready(p1);
    await until(d, 'ready_state', (s) => s.startIn > 0);
    const t0 = Date.now();
    d.emit('ready_go');
    await once(d, 'start_game');
    assert.ok(Date.now() - t0 < 400, 'Enter 는 바로 시작');
    await wait(800);
    assert.strictEqual(d.starts, 1, '카운트다운 타이머가 또 시작하면 안 됨');
  }

  // 6) 사진관 '사진 확인 → 꾸미기' 는 같은 판 안이라 기다리지 않습니다.
  {
    const { d, code } = await display('photobooth');
    const p1 = await phone(code, 'ph-1-abcdef');
    d.emit('d2c', { event: 'game_state', data: { phase: 'review' } });
    await once(p1, 'game_state');
    const t0 = Date.now();
    ready(p1);
    await once(d, 'start_game');
    assert.ok(Date.now() - t0 < 300, '사진 확인 단계는 바로 넘어가야 함');
  }

  // 7) 시간 제한: 판 도중에는 "이번 판 끝나면 닫힘" 만 알리고, 결과 화면이 되면 닫습니다.
  {
    const { d, code } = await display();
    const p1 = await phone(code, 'lim-1-abcdef');
    ready(p1);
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
    ready(p1);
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
    ready(p1);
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

  // 10) 10명 자리: 9P·10P 도 이름·색이 있고, 화면이 10P 에게만 보낸 것은 10P 에게만 갑니다(max 가 10 인 종목).
  {
    const { d, code, room } = await display('orchestra');
    if (room.max >= 10) {
      const ps = [];
      for (let i = 1; i <= 10; i++) ps.push(await phone(code, `ten-${i}-abcdef`));
      assert.deepStrictEqual(ps.map((p) => p.slot), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      const players = (await until(d, 'players', (x) => x.players.length === 10)).players;
      assert.deepStrictEqual(players.slice(8).map((p) => [p.name, typeof p.color]), [['9P', 'string'], ['10P', 'string']]);
      let wrong = false;
      ps[0].on('cue', () => { wrong = true; });
      const got = once(ps[9], 'cue');
      d.emit('d2c', { event: 'cue', slot: 10, data: { x: 1 } });
      assert.strictEqual((await got).x, 1);
      const eleventh = mk();
      eleventh.emit('join', { role: 'controller', room: code, token: 'ten-11-abcdef' });
      assert.strictEqual((await once(eleventh, 'room_full')).max, 10);
      await wait(100);
      assert.ok(!wrong, '10P 에게 보낸 것이 다른 폰에 가면 안 됨');
    }
  }

  sockets.forEach((s) => s.close());
  io.close();
  httpServer.close();
  console.log('ok: 준비 카운트다운·방 시간 제한 검사 통과');
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
