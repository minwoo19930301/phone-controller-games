import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanChat, chatRateCheck, CHAT_MAX_LEN } from '../public/common/chat-core.mjs';

test('cleanChat trims, collapses spaces, strips control chars', () => {
  assert.equal(cleanChat('  hi   there \n\t you '), 'hi there you');
  assert.equal(cleanChat('a\u0000b\u0007c'), 'a b c');
  assert.equal(cleanChat('x‮y'), 'x y');
  assert.equal(cleanChat(null), '');
  assert.equal(cleanChat(undefined), '');
  assert.equal(cleanChat(12), '12');
});

test('cleanChat caps length by code points', () => {
  assert.equal(cleanChat('a'.repeat(500)).length, CHAT_MAX_LEN);
  const emoji = '😀'.repeat(200);
  assert.equal(Array.from(cleanChat(emoji)).length, CHAT_MAX_LEN);
  assert.equal(cleanChat('abcdef', 3), 'abc');
});

test('cleanChat leaves html as plain text (callers use textContent)', () => {
  assert.equal(cleanChat('<b>x</b>'), '<b>x</b>');
});

test('chatRateCheck allows first, blocks fast second, allows after gap', () => {
  let r = chatRateCheck(undefined, 1000);
  assert.equal(r.ok, true);
  const s1 = r.state;
  r = chatRateCheck(s1, 1500);
  assert.equal(r.ok, false);
  assert.equal(r.wait, 300);
  assert.deepEqual(r.state, s1);
  r = chatRateCheck(s1, 1800);
  assert.equal(r.ok, true);
  assert.equal(r.state.last, 1800);
});

test('chatRateCheck does not mutate input and tolerates clock going backwards', () => {
  const s = { last: 5000 };
  chatRateCheck(s, 5100);
  assert.deepEqual(s, { last: 5000 });
  assert.equal(chatRateCheck(s, 100).ok, true);
});
