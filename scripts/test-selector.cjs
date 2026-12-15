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

function makePage(fetcher, pages = false) {
  let click, navigated;
  let nextTimer = 0;
  const timers = new Map();
  const fakeSetTimeout = (handler, ms) => { const id = ++nextTimer; timers.set(id, { handler, ms }); return id; };
  const fakeClearTimeout = (id) => timers.delete(id);
  const card = { href: pages ? "https://games.example/seoul/?srv=0" : `${servers[0]}/golf/`, addEventListener: (_, handler) => { click = handler; } };
  const elements = [];
  function makeElement(tag) {
    const element = { tag, style: {}, children: [], events: {}, setAttribute() {},
      append(...children) { this.children.push(...children); },
      addEventListener(name, handler) { this.events[name] = handler; },
      focus() { this.focused = true; }
    };
    elements.push(element);
    return element;
  }
  const window = {
    PCG_RENDER_SERVERS: pages ? undefined : servers,
    PCG_SERVER_COUNT: pages ? servers.length : undefined,
    document: { createElement: makeElement, body: { append() {} }, querySelectorAll: () => [card] },
    location: { assign: (url) => { navigated = url; } },
    addEventListener() {}
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('./selector-router'), 'utf8'), {
    window, URL, AbortController, setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout,
    fetch: fetcher
  });
  const noticeTimer = () => [...timers.values()].find((entry) => entry.ms === 400);
  return { click: (event) => click(event), elements, timers, noticeTimer, get navigated() { return navigated; } };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('a fast lookup goes straight to the chosen server without showing any notice', async () => {
  let prevented = false;
  const page = makePage(async (url) => response(url.includes('second') ? 0 : 2));
  await page.click({ button: 0, preventDefault() { prevented = true; } });
  const dialog = page.elements[0];
  assert.equal(prevented, true);
  assert.equal(page.navigated, `${servers[1]}/golf/`);
  assert.equal(dialog.hidden, true); // 안내가 한 번도 뜨지 않음
  assert.notEqual(dialog.style.display, 'grid');
  assert.equal(page.noticeTimer(), undefined); // 안내 타이머도 정리됨
  assert.equal([...page.timers.values()].some((timer) => timer.ms === 2000), false); // 더 이상 2초를 기다리지 않음
});

test('a slow lookup shows one short line after about 400 ms and moves on the moment it resolves', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const page = makePage(async (url) => { await gate; return response(url.includes('third') ? 0 : 3); });
  const pending = page.click({ button: 0, preventDefault() {} });
  await flush();
  const dialog = page.elements[0];
  const timer = page.noticeTimer();
  assert.ok(timer, 'the notice is scheduled, not shown yet');
  assert.equal(dialog.hidden, true);
  timer.handler(); // 400 ms 가 지남
  assert.equal(dialog.hidden, false);
  assert.equal(dialog.style.display, 'grid');
  const lines = page.elements.filter((element) => element.textContent);
  assert.equal(lines.length, 1);
  assert.match(lines[0].textContent, /연결하고 있어요/);
  const bar = page.elements.find(e => e.id === 'server-wait-bar');
  assert.ok(bar && bar.children.length === 1);
  assert.ok(dialog.children[0].children.includes(bar));
  assert.equal(page.elements.some((element) => element.tag === 'button'), false); // 확인 버튼 없음
  assert.equal(page.navigated, undefined);
  release();
  await pending;
  assert.equal(page.navigated, `${servers[2]}/golf/`);
});

test('an offline lookup falls back to the first configured server as soon as the lookup gives up', async () => {
  const page = makePage(async () => { throw Error('offline'); });
  await page.click({ button: 0, preventDefault() {} });
  assert.equal(page.navigated, `${servers[0]}/golf/`);
  assert.equal(page.noticeTimer(), undefined);
});

test('the lookup keeps its 1.8 s timeout (sleeping servers fall back after it)', async () => {
  const sleeping = (url, { signal }) => new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(Error('timeout'))); });
  const page = makePage(sleeping);
  const pending = page.click({ button: 0, preventDefault() {} });
  await flush();
  const lookupTimers = [...page.timers.values()].filter((entry) => entry.ms === 1800);
  assert.equal(lookupTimers.length, 3); // 후보 3대 모두 1.8초 제한
  assert.equal(page.navigated, undefined);
  for (const entry of lookupTimers) entry.handler();
  await pending;
  assert.equal(page.navigated, `${servers[0]}/golf/`);
});

test('Pages keeps the selected server number on the game URL and probes the same origin', async () => {
  const asked = [];
  const page = makePage(async url => {
    asked.push(url);
    return response(url === '/api/load?s=1' ? 0 : 1);
  }, true);
  await page.click({button: 0, preventDefault() {}});
  assert.deepEqual(asked.sort(), ['/api/load?s=0', '/api/load?s=1', '/api/load?s=2']);
  assert.equal(page.navigated, 'https://games.example/seoul/?srv=1');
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
