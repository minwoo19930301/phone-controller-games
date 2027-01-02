// 실제 TV·폰 모듈의 이벤트 경계. 소켓과 타이머만 직접 전달하고, 렌더러는 실행하지 않습니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as sim from '../public/burger/sim.mjs';
import * as kitchen from '../public/burger/kitchen.mjs';
import * as guide from '../public/burger/guide.mjs';
import * as layout from '../public/burger/layout.mjs';
import * as rules from '../public/burger/rules.mjs';

const noop = () => {};
const code = file => readFileSync(new URL('../public/' + file, import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '').replace(/^export /gm, '');
function setup() {
  const socket = new EventEmitter(), events = new EventEmitter(), elements = new Map(), timers = new Map();
  socket.connected = true;
  socket.volatile = socket;
  const el = id => {
    if (elements.has(id)) return elements.get(id);
    const node = new EventEmitter(), classes = new Set();
    elements.set(id, node);
    Object.assign(node, {
      children: [], dataset: {}, style: { setProperty: noop }, addEventListener: node.on.bind(node),
      appendChild: item => node.children.push(item), append: noop, setPointerCapture: noop,
      querySelector: el, querySelectorAll: () => [], getBoundingClientRect: () => ({ bottom: 10 }),
      classList: { add: k => classes.add(k), remove: k => classes.delete(k), contains: k => classes.has(k),
        toggle: (k, on) => on ? classes.add(k) : classes.delete(k) }
    });
    return node;
  };
  el('.k-status').children = [el('rep'), el('traffic'), el('party')];
  let seq = 0;
  const later = (f, ms) => { timers.set(++seq, { f, ms }); return seq; };
  const cancel = id => timers.delete(id);
  const env = {
    ...sim, ...kitchen, ...guide, ...layout, ...rules, location: { search: '?room=ABC&seed=1' },
    URLSearchParams, socket, el, events, io: () => socket, screen: {}, navigator: {}, history: { pushState: noop },
    document: Object.assign(el('doc'), { body: el('body'), documentElement: el('root'), fonts: { load: noop },
      getElementById: el, createElement: () => el(Symbol()), querySelector: el }),
    innerWidth: 390, innerHeight: 844, performance: { now: () => 1000 }, getComputedStyle: () => ({}),
    addEventListener: events.on.bind(events), requestAnimationFrame: noop, cancelAnimationFrame: noop,
    setTimeout: later, setInterval: later, clearTimeout: cancel, clearInterval: cancel,
    tick(ms) { for (const timer of [...timers.values()]) if (timer.ms === ms) timer.f(); },
    haptics: { listen: noop, config: noop, unlock: noop }, sendHaptic: noop,
    t: x => x, lang: () => 'ko', mountSwitcher: noop, audio: noop,
    createScene: () => ({ setMode: noop, ping: noop, beginDay: noop }),
    sfx: { events: noop, join: noop, dayStart: noop, stopLoops: noop },
    fields: { choice: noop, difficulty: noop }, PLAYER_COLORS: {},
    createSettings: () => ({ attach: noop, mount: noop, lock: noop, forState: noop, difficulty: () => 'normal', get: () => '1' }),
    createTutorialBoard: () => ({ attach: noop, hide: noop }),
    createPhoneSettings: () => ({ attach: noop, mount: noop, bindReady: noop }),
    createTutorial: () => ({ link: noop, setColor: noop, isRunning: () => false, firstTime: noop, setLinkVisible: noop })
  };
  env.window = env;
  runInNewContext(code('burger/kitchen-ui.js'), env);
  return env;
}
async function start(bots = 0) {
  const host = setup(), phone = setup();
  host.location.search += '&bots=' + bots;
  await runInNewContext('(async()=>{\n' + code('burger/game.js') + '\nObject.assign(window, { handleEvents, input });})()', host);
  runInNewContext('(()=>{\n' + code('play/burger/controller.js') + '\n})()', phone);
  const tv = host.__burger, mobile = phone.__burgerPhone;
  const user = { game: 'burger', slot: 1 };
  const join = connected => host.socket.emit('players', { players: [{ slot: 1, connected }] });
  const packets = [];
  phone.socket.on('c2d', ({ event, data }) => packets.push({ event, data: { ...data, slot: 1 } }));
  const deliver = ({ event, data }) => host.socket.emit(event, data);
  const update = () => phone.socket.emit('game_state', tv.buildState());
  const drag = () => {
    phone.el('surface').emit('pointerdown', { pointerId: 1, clientX: 120, clientY: 330 });
    phone.events.emit('pointermove', { pointerId: 1, clientX: 175, clientY: 330 });
  };
  const stock = () => {
    const w = tv.state().workers[0], g = layout.RING.G1;
    w.x = w.px = g.x; w.z = w.pz = g.z; w.vx = w.vz = 0;
    for (let frame = 0; frame < 45; frame++) tv.sim.step();
    update();
    return w;
  };
  join(true);
  phone.el('btnStart').emit('click');
  phone.socket.emit('assigned', user);
  tv.startGame(); update();
  return { host, phone, tv, mobile, user, join, packets, deliver, update, drag, stock };
}

test('폰 재접속·잠금·회전 중 잡고 있던 스틱과 버리기 타이머는 새 입력으로 이어지지 않는다', async () => {
  const { host, phone, mobile, user, join, packets, deliver, update, drag, stock } = await start();
  const w = stock(), hold = () => phone.el('.k-bin').emit('pointerdown', { button: 0, pointerId: 2 });
  const n = w.carry.owners.length;
  assert.ok(n > 0);
  drag(); hold();
  const move = packets.at(-1);
  assert.equal(move.event, 'move');
  phone.socket.connected = false; phone.socket.emit('disconnect'); join(false);
  deliver(move);
  assert.ok(w.auto);
  phone.socket.connected = true; join(true); phone.socket.emit('assigned', user); update();
  const size = packets.length;
  phone.tick(50); phone.tick(550);
  assert.equal(packets.length, size);
  assert.ok(w.auto && !mobile.stick.active);
  drag(); deliver(packets.at(-1));
  assert.ok(!w.auto);
  hold(); phone.events.emit('orientationchange');
  assert.equal(packets.at(-1).event, 'stop');
  phone.tick(550); assert.equal(packets.at(-1).event, 'stop');
  drag(); hold(); phone.document.hidden = true; phone.document.emit('visibilitychange');
  const hidden = packets.at(-1);
  assert.ok(hidden.data.hidden);
  deliver(hidden);
  assert.ok(w.auto);
  phone.document.hidden = false;
  phone.tick(550); assert.equal(packets.at(-1), hidden);
  drag(); hold(); phone.socket.emit('display_status', { connected: false });
  assert.ok(!mobile.stick.active);
  phone.socket.emit('display_status', { connected: true });
  phone.tick(550); assert.ok(!packets.some(p => p.event === 'kitchen'));
  assert.equal(w.carry.owners.length, n);
  drag(); assert.ok(!mobile.stick.active);
  update();
  drag(); deliver(packets.at(-1));
  assert.ok(!w.auto);
  host.socket.emit('players', { players: [] });
  assert.ok(w.auto);
});

test('쟁반을 새로 채우거나 영업을 다시 시작하면 이전 버리기·조리·입력·안내가 무효가 된다', async () => {
  const { host, phone, tv, mobile, packets, deliver, update, stock } = await start();
  const hold = () => phone.el('.k-bin').emit('pointerdown', { button: 0, pointerId: 2 });
  const w = stock();
  hold(); phone.tick(550);
  const stale = packets.at(-1);
  assert.equal(stale.data.action, 'discard');
  assert.equal(stale.data.load, w.load);
  deliver(stale);
  assert.equal(w.carry.owners.length, 0);
  hold(); // 폰이 빈 쟁반을 보지 못한 사이에 같은 재료를 같은 개수로 다시 담음
  w.x = w.px = w.z = w.pz = 0;
  tv.sim.step();
  stock();
  assert.notEqual(w.load, stale.data.load);
  phone.tick(550);
  assert.equal(packets.at(-1), stale);
  deliver(stale);
  assert.ok(w.carry.owners.length);
  mobile.send('kitchen', { action: 'fries' });
  const fries = packets.at(-1);
  deliver(fries);
  assert.ok(tv.state().kitchen.fries.remaining);
  tv.state().t = 50;
  host.handleEvents([{ type: 'wrong', slot: 1, worker: w.id }]);
  assert.equal(tv.buildState().p[1].h, '패티부터 내려요');
  hold();
  tv.backToLobby(); tv.startGame(); update();
  assert.notEqual(tv.buildState().shift, stale.data.shift);
  assert.equal(tv.buildState().p[1].h, '그릴로 가서 패티를 받아요');
  const next = stock();
  assert.equal(next.load, stale.data.load);
  phone.tick(550);
  assert.equal(packets.at(-1), fries);
  deliver(stale); deliver(fries);
  host.socket.emit('stop', { slot: 1, shift: stale.data.shift, hidden: true });
  assert.ok(next.carry.owners.length && !next.auto);
  assert.equal(tv.state().kitchen.fries.remaining, 0);
  hold(); phone.tick(550); deliver(packets.at(-1));
  assert.equal(next.carry.owners.length, 0);
});

test('이동하며 새 탭으로 자리를 넘기면 첫 상태로 영업을 식별해 직전 스틱을 즉시 끈다', async () => {
  const { host, tv, drag, deliver, packets, user } = await start();
  drag(); deliver(packets.at(-1));
  assert.equal(host.input[1].x, 1);
  const replacement = setup();
  runInNewContext('(()=>{\n' + code('play/burger/controller.js') + '\n})()', replacement);
  replacement.socket.on('c2d', ({ event, data }) => deliver({ event, data: { ...data, slot: 1 } }));
  replacement.el('btnStart').emit('click');
  replacement.socket.emit('assigned', { ...user, rejoined: true });
  replacement.socket.emit('display_status', { connected: true });
  replacement.socket.emit('game_state', tv.buildState());
  assert.equal(host.input[1], null);
});

test('연결이 끊긴 동안 다음 영업이 끝나면 현재 결과를 복원한다', async () => {
  const { phone, user } = await start();
  const result = title => phone.socket.emit('game_state', { phase: 'over', results: { 1: { title } } });
  phone.socket.emit('result', { title: '수금 담당' });
  result('수금 담당');
  assert.equal(phone.el('resTitle').textContent, '수금 담당');
  phone.socket.emit('disconnect');
  phone.socket.emit('assigned', user);
  result('버거 장인');
  assert.equal(phone.el('resTitle').textContent, '버거 장인');
});

test('여덟 자리 합류·재접속이 반복되어도 봇과 직원이 중첩되거나 잘못된 쟁반이 비지 않는다', async () => {
  const { host, tv } = await start(1);
  const S = tv.state(), bot = S.workers.find(w => w.slot === 8);
  assert.equal(bot.kind, 'bot');
  for (let i = 0; i < 300 && !bot.carry.owners.length; i++) tv.sim.step();
  const n = bot.carry.owners.length;
  assert.ok(n > 0);
  const players = Array.from({ length: 8 }, (_, i) => ({ slot: i + 1, connected: true }));
  const sync = () => host.socket.emit('players', { players: structuredClone(players) });
  sync(); sync();
  assert.equal(bot.kind, 'player');
  assert.equal(S.workers.filter(w => w.kind === 'player').length, 8);
  const turn = tv.buildState();
  for (const p of players) {
    if (p.slot !== 8) host.socket.emit('kitchen', { slot: p.slot, action: 'discard', load: bot.load, shift: turn.shift });
    p.connected = false;
  }
  sync();
  host.socket.emit('kitchen', { slot: 8, action: 'discard', load: bot.load, shift: turn.shift });
  assert.equal(bot.carry.owners.length, n);
  for (const p of players) p.connected = true;
  sync();
  assert.equal(S.workers.length, 8);
  assert.ok(S.workers.every(w => w.auto));
  assert.equal(new Set(S.workers.map(w => w.slot)).size, 8);
  for (const p of players) host.socket.emit('move', { slot: p.slot, x: 1, y: 0, shift: turn.shift });
  assert.ok(S.workers.every(w => !w.auto));
  assert.equal(bot.carry.owners.length, n);
});
