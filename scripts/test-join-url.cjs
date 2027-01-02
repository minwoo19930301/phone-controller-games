const test = require('node:test');
const assert = require('node:assert/strict');
const { createJoinUrl, indexInPage } = require('../join-url');

const page = '<script>window.PCG_SERVER_COUNT = 2; window.PCG_RENDER_SERVERS = [null,"https://pcg-2.onrender.com","https://pcg.onrender.com"];</script>';
const ok = { ok: true, text: async () => page };
const ask = { secure: false, play: '/play/fishing/', code: 'ABCD' };
const direct = (host) => ({ ...ask, headers: { host, 'x-forwarded-proto': 'https' } });
const make = (fetcher, now) => createJoinUrl({ selector: 'https://pick.pages.dev', fetcher, now });

test('선택 화면 목록에서 서버 번호를 찾음', () => {
  assert.equal(indexInPage(page, 'pcg.onrender.com'), 2);
  assert.equal(indexInPage(page, 'other.onrender.com'), null);
  assert.equal(indexInPage('<html></html>', 'pcg.onrender.com'), null);
});

test('게임 서버를 직접 열어도 QR 에는 onrender.com 이 없음', async () => {
  const r = await make(async () => ok)(direct('pcg.onrender.com'));
  assert.equal(r.url, 'https://pick.pages.dev/play/fishing/?room=ABCD&srv=2');
  assert.equal(r.proto, 'https');
});

test('선택 화면으로 들어온 요청과 내 컴퓨터 서버는 그대로이고 묻지도 않음', async () => {
  const f = make(async () => { throw new Error('부르면 안 됨'); });
  const proxied = { host: 'pcg.onrender.com', 'x-pcg-host': 'pick.pages.dev', 'x-pcg-proto': 'https', 'x-pcg-srv': '7' };
  assert.equal((await f({ ...ask, headers: proxied })).url, 'https://pick.pages.dev/play/fishing/?room=ABCD&srv=7');
  const local = await f({ ...ask, headers: { host: '192.168.0.5:3000' } });
  assert.deepEqual(local, { url: 'http://192.168.0.5:3000/play/fishing/?room=ABCD', proto: 'http' });
});

test('선택 화면이 꺼졌거나 목록에 없으면 연 주소를 그대로 써서 참가는 됨', async () => {
  for (const f of [async () => { throw new Error('down'); }, async () => ({ ok: false }), async () => ok]) {
    const r = await make(f)(direct('unlisted.onrender.com'));
    assert.equal(r.url, 'https://unlisted.onrender.com/play/fishing/?room=ABCD');
  }
});

test('번호는 잠시 기억하고, 못 읽은 동안은 알던 번호를 씀', async () => {
  let t = 0, calls = 0, up = true;
  const f = make(async () => { calls++; if (!up) throw new Error('down'); return ok; }, () => t);
  await Promise.all([f(direct('pcg.onrender.com')), f(direct('pcg.onrender.com'))]);
  await f(direct('pcg.onrender.com'));
  assert.equal(calls, 1);
  t += 11 * 60 * 1000; up = false;
  assert.match((await f(direct('pcg.onrender.com'))).url, /pick\.pages\.dev.*srv=2$/);
  assert.equal(calls, 2);
});
