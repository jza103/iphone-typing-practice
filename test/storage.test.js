import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTaps, saveTaps, clearTaps, MAX_TAPS } from '../src/storage.js';

function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('round-trips and clears', () => {
  const s = memStore();
  assert.deepEqual(loadTaps(s), []);
  saveTaps([{ intended: 'a' }], s);
  assert.deepEqual(loadTaps(s), [{ intended: 'a' }]);
  clearTaps(s);
  assert.deepEqual(loadTaps(s), []);
});

test('keeps only the newest MAX_TAPS taps', () => {
  const s = memStore();
  const many = Array.from({ length: MAX_TAPS + 10 }, (_, i) => ({ i }));
  const kept = saveTaps(many, s);
  assert.equal(kept.length, MAX_TAPS);
  assert.equal(kept[0].i, 10);
});

test('survives corrupt data and missing storage', () => {
  const s = memStore();
  s.setItem('typing-trainer.taps.v1', '{nope');
  assert.deepEqual(loadTaps(s), []);
  assert.deepEqual(loadTaps(undefined), []);
});
