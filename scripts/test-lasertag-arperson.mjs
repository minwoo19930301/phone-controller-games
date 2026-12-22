// 사람 알아보기 공통 계산: node --test scripts/test-lasertag-arperson.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { aimAt, identifyIn, validDescriptor } from '../public/common/ar-person/person.mjs';

// 브라우저용 .js 라 node 에서는 글로 읽어 모듈로 불러옵니다.
const { download } = await import(`data:text/javascript,${encodeURIComponent(readFileSync(new URL('../public/common/ar-person/detect-core.js', import.meta.url), 'utf8'))}`);
const demo = JSON.parse(readFileSync(new URL('../public/common/ar-person/demo/profiles.json', import.meta.url), 'utf8'));
const roster = demo.map((p, i) => ({ slot: i + 1, d: p.d }));

test('예시 다섯 명은 서로 헷갈리지 않아요', () => {
  demo.forEach((p, i) => {
    assert.ok(validDescriptor(p.d));
    assert.equal(identifyIn(p.d, roster, null).slot, i + 1);
  });
});

test('조준 결과는 화면 가운데 사람이에요', () => {
  const tracks = [{ box: { x: 0, y: 100, w: 80, h: 300 }, d: demo[0].d }, { box: { x: 180, y: 200, w: 120, h: 500 }, d: demo[1].d }];
  const hit = aimAt(tracks, 450, 800, { roster, self: 5 });
  assert.equal(hit.slot, 2);
  assert.equal(hit.confidence, 1);
  assert.equal(hit.zone, 'torso');
  assert.equal(hit.box, tracks[1].box);
  assert.equal(aimAt([tracks[0]], 450, 800, { roster }), null);
  // 내 옷은 후보에서 빠져요
  assert.equal(aimAt(tracks, 450, 800, { roster, self: 2 }).slot, null);
});

test('명단에 등록한 사람이 없으면 헷갈림이 아니라 모르는 사람이에요', () => {
  assert.equal(identifyIn(demo[0].d, [{ slot: 1, d: null }, { slot: 2, d: null }, { slot: 3, d: null }], 1).why, 'stranger');
});

test('받다가 멈추면 기다리지 않고 알려 줘요', async () => {
  const srv = createServer((req, res) => { res.write('abc'); if (req.url === '/ok') setTimeout(() => res.end('def'), 60); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  assert.equal((await download(`${base}/ok`, 6, () => {}, 400)).length, 6);
  await assert.rejects(download(`${base}/hang`, 6, () => {}, 150), (e) => e.stalled === true);
  srv.closeAllConnections(); srv.close();
});
