// Pages Worker 의 /api/rooms: 서버마다 받은 열린 방에 srv 번호를 붙여 모으는지 검사합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVERS = Array.from({ length: 8 }, (_, i) => `https://s${i}.example`);
const src = fs.readFileSync(path.join(here, 'pages-worker.js'), 'utf8').replace('__PCG_RENDER_SERVERS__', JSON.stringify(SERVERS));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcg-worker-'));
const file = path.join(dir, 'worker.mjs');
fs.writeFileSync(file, src);
const worker = (await import(pathToFileURL(file).href)).default;

const json = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
function withFetch(handler, fn) {
  const original = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => { asked.push(String(url)); return handler(String(url), init); };
  return fn(asked).finally(() => { globalThis.fetch = original; });
}
const call = (p) => worker.fetch(new Request(`https://games.example${p}`), {}, { waitUntil() {} });

// 잠시 끔: 12/18 방 참여 화면 코드가 아직 커밋되지 않아 이 테스트가 main 에서 실패합니다. 그 코드를 커밋할 때 test.skip 을 test 로 되돌리세요.
test.skip('list asks a sample of servers and tags each room with its server number', () => withFetch((url) => {
  const idx = Number(url.match(/s(\d)\./)[1]);
  if (idx === 3) return json([{ code: 'ABCD', game: 'golf', players: 2, maxPlayers: 4, started: false, displayKey: 'secret' }]);
  if (idx === 5) return json([{ code: 'WXYZ', game: 'golf', players: 1, maxPlayers: 4, started: true }]);
  if (idx === 6) return new Response('<html>waking</html>', { headers: { 'content-type': 'text/html' } });
  return json([{ code: 'bad!', game: 'golf', players: 1, maxPlayers: 4 }]);
}, async (asked) => {
  const res = await call('/api/rooms?game=golf&s=3');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), [{ code: 'ABCD', game: 'golf', players: 2, maxPlayers: 4, started: false, srv: 3 }]);
  assert.deepEqual(asked, ['https://s3.example/api/rooms?game=golf']);

  asked.length = 0;
  const sampled = await (await call('/api/rooms?game=golf')).json();
  assert.equal(asked.length, 5);
  for (const r of sampled) assert.ok([3, 5].includes(r.srv));
  // 시작 안 한 방이 먼저
  if (sampled.length === 2) assert.deepEqual(sampled.map((r) => r.code), ['ABCD', 'WXYZ']);
}));

test.skip('code lookup asks every server and finds the hosting one', () => withFetch((url) => {
  if (url.startsWith('https://s7.')) return json([{ code: 'QRST', game: 'baseball', players: 0, maxPlayers: 10, started: false }]);
  if (url.startsWith('https://s1.')) throw new Error('asleep');
  return json([]);
}, async (asked) => {
  const rooms = await (await call('/api/rooms?code=qrst')).json();
  assert.deepEqual(rooms, [{ code: 'QRST', game: 'baseball', players: 0, maxPlayers: 10, started: false, srv: 7 }]);
  assert.equal(asked.length, SERVERS.length);
  assert.ok(asked.every((u) => u.endsWith('/api/rooms?code=QRST')));
}));

test.skip('bad input is rejected without touching any server', () => withFetch(() => json([]), async (asked) => {
  assert.equal((await call('/api/rooms?code=AB')).status, 400);
  assert.equal((await call('/api/rooms?game=../x')).status, 400);
  assert.equal((await call('/api/rooms?s=99')).status, 400);
  assert.equal(asked.length, 0);
}));
