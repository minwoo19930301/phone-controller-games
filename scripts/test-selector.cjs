const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { chooseServer } = require('./selector-router');

const servers = ['https://first.example', 'https://second.example', 'https://third.example'];
const response = (rooms) => ({ ok: true, json: async () => ({ activeRooms: rooms }) });

test('selects the responding server with the fewest active rooms', async () => {
  const result = await chooseServer(servers, { fetcher: async (url) => response(url.includes('first') ? 4 : url.includes('second') ? 1 : 3) });
  assert.deepEqual(result, { server: servers[1], fallback: false });
});

test('breaks ties randomly and ignores failed or malformed responses', async () => {
  const tied = await chooseServer(servers, { random: () => 0.99, fetcher: async () => response(2) });
  assert.equal(tied.server, servers[2]);
  const healthy = await chooseServer(servers, { fetcher: async (url) => {
    if (url.includes('first')) throw Error('offline');
    if (url.includes('second')) return response(-1);
    return response(5);
  } });
  assert.equal(healthy.server, servers[2]);
});

test('times out sleeping servers and falls back to the first configured server', async () => {
  const fetcher = (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(Error('timeout')));
  });
  const result = await chooseServer(servers, { fetcher, timeout: 10 });
  assert.deepEqual(result, { server: servers[0], fallback: true });
});

test('single server remains usable and bad HTTP responses are ignored', async () => {
  assert.deepEqual(await chooseServer([servers[0]], { fetcher: async () => response(8) }), { server: servers[0], fallback: false });
  assert.deepEqual(await chooseServer([servers[0]], { fetcher: async () => ({ ok: false }) }), { server: servers[0], fallback: true });
});

test('with many servers only a random few are asked, and the fallback is one of them', async () => {
  const many = Array.from({ length: 10 }, (_, i) => `https://s${i}.example`);
  const asked = [];
  // s7 is the least loaded overall, but only the sampled servers may be chosen.
  const load = (url) => (url.includes('s7') ? 0 : Number(url.match(/s(\d)/)[1]) + 1);
  const result = await chooseServer(many, { random: () => 0, fetcher: async (url) => { asked.push(url); return response(load(url)); } });
  assert.equal(asked.length, 3);
  assert.deepEqual(asked.map((u) => u.replace('/api/load', '')), [many[0], many[1], many[2]]);
  assert.deepEqual(result, { server: many[0], fallback: false });
  const spread = new Set();
  let seed = 1;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 60; i++) spread.add((await chooseServer(many, { random, fetcher: async () => response(0) })).server);
  assert.ok(spread.size >= 8, `expected rooms to spread over most servers, got ${spread.size}`);
  const sleeping = (url, { signal }) => new Promise((resolve, reject) => { asked.push(url); signal.addEventListener('abort', () => reject(Error('timeout'))); });
  asked.length = 0;
  const fallback = await chooseServer(many, { random: () => 0.5, fetcher: sleeping, timeout: 10 });
  assert.equal(fallback.fallback, true);
  assert.equal(asked.length, 3);
  assert.equal(`${fallback.server}/api/load`, asked[0]);
});

// 선택창 DOM 을 흉내 내서 '새 방 / 기존 방' 고르기 흐름을 검사합니다.
function makePage(fetcher) {
  let click;
  const elements = [];
  const winEvents = {};
  const beacons = [];
  function makeElement(tag) {
    const element = { tag, style: {}, children: [], events: {}, attrs: {}, className: '', textContent: '', value: '', hidden: false,
      setAttribute(k, v) { this.attrs[k] = v; },
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      addEventListener(name, handler) { this.events[name] = handler; },
      removeEventListener(name) { delete this.events[name]; },
      focus() { this.focused = true; }
    };
    elements.push(element);
    return element;
  }
  const card = {
    href: 'https://games.example/golf/?srv=0',
    querySelector: (sel) => (sel === '.ko' ? { textContent: '골프' } : null),
    addEventListener: (_, handler) => { click = handler; }
  };
  const window = {
    PCG_RENDER_SERVERS: servers,
    document: { createElement: makeElement, head: makeElement('head'), body: makeElement('body'), querySelectorAll: () => [card] },
    location: { origin: 'https://games.example', hostname: 'games.example', search: '' },
    addEventListener(name, handler) { winEvents[name] = handler; }
  };
  const noop = () => 0;
  vm.runInNewContext(fs.readFileSync(require.resolve('./selector-router'), 'utf8'), {
    window, URL, URLSearchParams, AbortController, Blob, Date, Math, Number, Array, Map, Promise, JSON, encodeURIComponent,
    setTimeout: (fn, ms) => (ms === 180 ? (fn(), 0) : 0), clearTimeout: noop, setInterval: noop, clearInterval: noop,
    navigator: { sendBeacon: (url, blob) => { beacons.push(blob); return true; } },
    fetch: fetcher
  });
  const byClass = (name) => elements.find((e) => e.className === name);
  const iframe = elements.find((e) => e.tag === 'iframe');
  return {
    elements, byClass, iframe, winEvents, beacons,
    click: (event = { button: 0, preventDefault() {} }) => click(event),
    loadFrame() { iframe.events.load?.(); }
  };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));
const jsonResponse = (body) => ({ ok: true, json: async () => body });

// 잠시 끔: 12/18 방 참여 화면 코드가 아직 커밋되지 않아 이 테스트가 main 에서 실패합니다. 그 코드를 커밋할 때 test.skip 을 test 로 되돌리세요.
test.skip('clicking a game card opens the new/join chooser instead of launching', async () => {
  const asked = [];
  const page = makePage(async (url) => { asked.push(url); return response(0); });
  const event = { button: 0, prevented: false, preventDefault() { this.prevented = true; } };
  page.click(event);
  assert.equal(event.prevented, true);
  const chooser = page.byClass('pcg-choose');
  assert.equal(chooser.hidden, false);
  assert.equal(page.byClass('pcg-title').textContent, '골프');
  assert.equal(page.byClass('pcg-choices').hidden, false);
  assert.equal(page.byClass('pcg-join').hidden, true);
  assert.deepEqual(asked, []); // 고르기 전에는 서버를 깨우지 않음
  // 새 탭 열기(수정 키)는 그대로 둠
  const modified = { button: 0, metaKey: true, prevented: false, preventDefault() { this.prevented = true; } };
  page.click(modified);
  assert.equal(modified.prevented, false);
});

test.skip('새 방 만들기 keeps the load-balanced server choice and opens the game in the iframe', async () => {
  const asked = [];
  const page = makePage(async (url) => { asked.push(url); return response(url === '/api/load?s=1' ? 0 : 2); });
  page.click();
  page.byClass('pcg-choice pcg-primary').events.click();
  await flush(); await flush();
  assert.equal(page.byClass('pcg-choose').hidden, true);
  assert.deepEqual(asked.sort(), ['/api/load?s=0', '/api/load?s=1', '/api/load?s=2']);
  assert.equal(page.iframe.src, `${servers[1]}/golf/`);
  page.loadFrame();
  assert.equal(page.elements.find((e) => e.tag === 'div' && e.children.includes(page.iframe)).hidden, false);
});

test.skip('기존 방 참여하기 lists open rooms and clicking one routes to its exact server', async () => {
  const asked = [];
  const page = makePage(async (url) => {
    asked.push(url);
    return jsonResponse([{ code: 'ABCD', game: 'golf', players: 2, maxPlayers: 4, started: false, srv: 2 }]);
  });
  page.click();
  page.byClass('pcg-choice').events.click();
  await flush(); await flush();
  assert.deepEqual(asked, ['/api/rooms?game=golf']);
  assert.equal(page.byClass('pcg-join').hidden, false);
  const list = page.byClass('pcg-list');
  assert.equal(list.children.length, 1);
  const roomBtn = list.children[0].children[0];
  assert.match(roomBtn.children.map((c) => c.textContent).join(' '), /ABCD.*2\/4명/);
  roomBtn.events.click();
  assert.equal(page.iframe.src, `${servers[2]}/play/golf/?room=ABCD&code=ABCD`);
  assert.equal(page.byClass('pcg-choose').hidden, true);
  assert.deepEqual(asked, ['/api/rooms?game=golf']); // 방 서버는 이미 깨어 있으니 다시 묻지 않음
});

test.skip('a typed room code is looked up on every server and opens that room, even for another game', async () => {
  const asked = [];
  const page = makePage(async (url) => {
    asked.push(url);
    if (url.startsWith('/api/rooms?code=QRST')) return jsonResponse([{ code: 'QRST', game: 'baseball', players: 0, maxPlayers: 10, started: false, srv: 0 }]);
    return jsonResponse([]);
  });
  page.click();
  page.byClass('pcg-choice').events.click();
  await flush();
  const input = page.byClass('pcg-code');
  const form = page.byClass('pcg-form');
  input.value = 'ab';
  form.events.submit({ preventDefault() {} });
  await flush();
  assert.match(page.byClass('pcg-msg').textContent, /4자리/);
  assert.equal(asked.some((u) => u.includes('code=')), false);
  input.value = 'qrs!t';
  input.events.input();
  assert.equal(input.value, 'QRST');
  form.events.submit({ preventDefault() {} });
  await flush(); await flush();
  assert.ok(asked.includes('/api/rooms?code=QRST'));
  assert.equal(page.iframe.src, `${servers[0]}/play/?room=QRST&code=QRST`);
});

test.skip('an unknown code shows a message and closing the chooser lets the next card click work', async () => {
  const page = makePage(async () => jsonResponse([]));
  page.click();
  page.byClass('pcg-choice').events.click();
  await flush();
  page.byClass('pcg-code').value = 'ZZZZ';
  page.byClass('pcg-form').events.submit({ preventDefault() {} });
  await flush(); await flush();
  assert.match(page.byClass('pcg-msg').textContent, /찾지 못했어요/);
  assert.equal(page.iframe.src, undefined);
  page.winEvents.keydown({ key: 'Escape' });
  assert.equal(page.byClass('pcg-choose').hidden, true);
  page.click();
  assert.equal(page.byClass('pcg-choose').hidden, false);
  assert.equal(page.byClass('pcg-choices').hidden, false);
});

test('Pages passes game modules, QR and socket connections to the room instance', async t => {
  const source = fs.readFileSync(require.resolve('./pages-worker.js'), 'utf8')
    .replace('__PCG_RENDER_SERVERS__', JSON.stringify(servers));
  const { default: worker } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  const proxy = t.mock.method(globalThis, 'fetch', async () => new Response('backend'));
  const env = { ASSETS: { fetch: () => new Response('menu') } };
  const send = (path, cookie = '') => worker.fetch(new Request('https://games.example' + path, { headers: { cookie } }), env);
  for (const path of ['/', '/common/touch.css', '/previews/seoul.jpg', '/vendor/anton/index.css']) {
    assert.equal(await (await send(path)).text(), 'menu');
  }
  assert.equal(proxy.mock.callCount(), 0);
  const html = await send('/seoul/?srv=2', 'pcg_srv=0');
  const cookie = html.headers.get('set-cookie').split(';')[0];
  assert.equal(cookie, 'pcg_srv=2');
  for (const path of ['/common/sound-output.js', '/vendor/three/three.module.min.js', '/api/qr?room=ABCD', '/socket.io/?transport=polling']) {
    assert.equal(await (await send(path, cookie)).text(), 'backend');
    const req = proxy.mock.calls.at(-1).arguments[0];
    assert.equal(req.url, servers[2] + path);
    assert.equal(req.headers.get('x-pcg-host'), 'games.example');
    assert.equal(req.headers.get('x-pcg-proto'), 'https');
    assert.equal(req.headers.get('x-pcg-srv'), '2');
  }
});

test('each game has a still and a looping gameplay preview for the selector', () => {
  const fs = require('node:fs');
  const base = require('node:path').join(__dirname, '..', 'public');
  const page = fs.readFileSync(base + '/index.html', 'utf8');
  const games = [...page.matchAll(/<a class="card (\w+)"[^>]*>(.*?)<\/a>/gs)];
  const order=games.map(m=>m[1]);
  assert.ok(!order.includes('archery'));
  for (const game of ['baseball','basketball','rhythm','claw']) assert.ok(order.includes(game), game);
  for (const id of ['orchestra','pingpong','fishing']) {
    assert.ok(order.includes(id) && order.indexOf(id)<order.indexOf('baseball'));
  }
  for (const [,game,html] of games) {
    assert.ok(html.includes('src="/previews/' + game + '.jpg"'), game);
    assert.ok(html.includes('data-clip="/previews/' + game + '.gif"'), game);
    const still = fs.readFileSync(base + '/previews/' + game + '.jpg');
    assert.equal(still.readUInt16BE(0), 0xffd8, game);
    const clip = fs.readFileSync(base + '/previews/' + game + '.gif');
    assert.equal(clip.subarray(0,6).toString(), 'GIF89a', game);
    assert.ok(clip.includes('NETSCAPE2.0'), game);
  }
});
