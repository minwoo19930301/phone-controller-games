// 사람 알아보기 공통 계산: node --test scripts/test-lasertag-arperson.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aimAt, identifyIn, validDescriptor } from '../public/common/ar-person/person.mjs';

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
