import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../src/session.js';

function clock() {
  let t = 1000;
  const now = () => t;
  now.advance = (ms) => (t += ms);
  return now;
}

function type(s, chars) {
  return [...chars].map((c) => s.input(c));
}

test('advances only on the correct key and records misses', () => {
  const now = clock();
  const s = new Session('ab', { now });
  assert.deepEqual(s.input('s'), { ok: false, intended: 'a', firstTry: true });
  assert.equal(s.pos, 0);
  assert.deepEqual(s.input('a'), { ok: true, intended: 'a', firstTry: false });
  assert.equal(s.expected, 'b');
  now.advance(6000);
  s.input('b');
  assert.ok(s.done);
  assert.equal(s.input('c'), null);
  const st = s.stats();
  assert.equal(st.taps, 3);
  assert.equal(st.misses, 1);
  assert.equal(st.accuracy, 50); // 1 of 2 letters right first time
  // 2 chars in 6 s = 0.4 words / 0.1 min = 4 wpm
  assert.ok(Math.abs(st.wpm - 4) < 1e-9);
  assert.ok(s.errorsAt.has(0));
});

test('taps made while stuck on a letter do not lower accuracy again', () => {
  // Miss the h, then keep typing "e " out of habit before fixing it.
  const extra = new Session('the cat');
  const results = type(extra, 'tje h');
  assert.deepEqual(results.map((r) => r.firstTry), [true, true, false, false, false]);
  const st = extra.stats();
  assert.equal(st.misses, 1);
  assert.equal(st.taps, 5);
  // 2 letters attempted (t, h), 1 missed.
  assert.equal(st.accuracy, 50);
  type(extra, 'e cat');
  assert.ok(extra.done);
  assert.ok(Math.abs(extra.stats().accuracy - (6 / 7) * 100) < 1e-9);
});

test('timer starts on first tap', () => {
  const now = clock();
  const s = new Session('hi', { now });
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

test('retype mode inserts copies of a missed word right after it', () => {
  const s = new Session('the cat sat', { repeatMisses: 3 });
  type(s, 'the cst');
  assert.equal(s.text, 'the cat sat');
  type(s, 'at');
  assert.equal(s.text, 'the cat cat cat cat sat');
  assert.ok(!s.isRepeat(5));
  assert.ok(s.isRepeat(8) && s.isRepeat(12) && s.isRepeat(16));
  assert.ok(!s.isRepeat(7) && !s.isRepeat(20));
  type(s, ' cat cat cat sat');
  assert.ok(s.done);
});

test('a clean word is not repeated', () => {
  const s = new Session('the cat', { repeatMisses: 3 });
  type(s, 'the cat');
  assert.equal(s.text, 'the cat');
  assert.ok(s.done);
});

test('missing the last word still queues retypes before finishing', () => {
  const s = new Session('go', { repeatMisses: 2 });
  type(s, 'gpo');
  assert.equal(s.text, 'go go go');
  assert.ok(!s.done);
});

test('a miss inside a retype adds one more copy', () => {
  const s = new Session('ab cd', { repeatMisses: 2 });
  type(s, 'xab');
  assert.equal(s.text, 'ab ab ab cd');
  type(s, ' axb'); // miss in the first retype
  assert.equal(s.text, 'ab ab ab ab cd');
  assert.ok(s.isRepeat(9) && s.isRepeat(6));
  assert.ok(!s.isRepeat(12));
  type(s, ' ab ab cd');
  assert.ok(s.done);
});

test('spelling slips still miss the word but are counted apart from aim misses', () => {
  const s = new Session('tomorrow is', { repeatMisses: 2 });
  // "tommorrow": an m where the second o should be, flagged as a slip.
  type(s, 'tom');
  s.input('m', { slip: true });
  type(s, 'orrow');
  const st = s.stats();
  assert.equal(st.slips, 1);
  assert.equal(st.misses, 0);
  assert.ok(st.accuracy < 100);
  assert.equal(s.text, 'tomorrow tomorrow tomorrow is', 'word is still retyped');
});

test('extra taps while stuck after a slip do not change the counts', () => {
  const s = new Session('ab');
  s.input('x', { slip: true });
  s.input('y');
  s.input('z', { slip: true });
  assert.deepEqual([s.stats().slips, s.stats().misses], [1, 0]);
});
