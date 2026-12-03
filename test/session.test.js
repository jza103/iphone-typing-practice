import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../src/session.js';

function clock() {
  let t = 1000;
  const now = () => t;
  now.advance = (ms) => (t += ms);
  return now;
}

test('advances only on the correct key and records misses', () => {
  const now = clock();
  const s = new Session('ab', now);
  assert.deepEqual(s.input('s'), { ok: false, intended: 'a' });
  assert.equal(s.pos, 0);
  assert.deepEqual(s.input('a'), { ok: true, intended: 'a' });
  assert.equal(s.expected, 'b');
  now.advance(6000);
  s.input('b');
  assert.ok(s.done);
  assert.equal(s.input('c'), null);
  const st = s.stats();
  assert.equal(st.taps, 3);
  assert.equal(st.misses, 1);
  assert.ok(Math.abs(st.accuracy - 200 / 3) < 1e-9);
  // 2 chars in 6 s = 0.4 words / 0.1 min = 4 wpm
  assert.ok(Math.abs(st.wpm - 4) < 1e-9);
  assert.ok(s.errorsAt.has(0));
});

test('timer starts on first tap', () => {
  const now = clock();
  const s = new Session('hi', now);
  now.advance(10000);
  assert.equal(s.elapsedMs(), 0);
  s.input('h');
  now.advance(500);
  assert.equal(s.elapsedMs(), 500);
});

test('non-character keys count as misses', () => {
  const s = new Session('a');
  assert.equal(s.input(null).ok, false);
  assert.equal(s.stats().misses, 1);
});
