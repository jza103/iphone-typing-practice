import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressSeries, wpmFromTaps, bucketStats, dayKey, trend, MIN_LETTERS } from '../src/progress.js';

const KW = 34.7;
// A run of `n` taps, `gap` ms apart, all hits unless listed in `miss` (index -> registered key).
function run(start, n, { gap = 300, s = 1, e, miss = {}, slip = {}, dx = 2, dy = 3 } = {}) {
  return Array.from({ length: n }, (_, i) => ({
    t: start + i * gap, s, e, f: 1, intended: 'a',
    registered: miss[i] ?? (slip[i] ? 'p' : 'a'),
    dx: slip[i] ? 300 : dx, dy, keyW: KW, keyH: 45, ...(slip[i] ? { slip: 1 } : {}),
  }));
}

test('wpm counts hits over active typing time, ignoring long pauses', () => {
  // 60 hits, 200 ms apart = 11.8 s typing -> 12 words / (11.8/60 min) ≈ 61 wpm
  const taps = run(0, 60, { gap: 200 });
  assert.ok(Math.abs(wpmFromTaps(taps) - 12 / (59 * 200 / 60000)) < 1e-9);
  // Same taps with a 1-minute pause in the middle: pause excluded.
  const paused = [...run(0, 30, { gap: 200 }), ...run(60000, 30, { gap: 200 })];
  assert.ok(wpmFromTaps(paused) > 55);
  assert.equal(wpmFromTaps(run(0, 5)), null, 'too little time to judge');
});

test('bucket stats split aim misses from spelling slips', () => {
  const taps = run(0, 20, { miss: { 3: 's' }, slip: { 7: true } });
  const b = bucketStats(taps);
  assert.equal(b.letters, 20);
  assert.equal(b.aimMisses, 1);
  assert.equal(b.slips, 1);
  assert.equal(b.accuracy, 90);
  assert.equal(b.aimPer100, 5);
  assert.equal(b.slipsPer100, 5);
  assert.ok(Math.abs(b.offset - Math.hypot(2, 3)) < 1e-9, 'slips left out of aim distance');
});

test('groups by day and by exercise, dropping tiny buckets', () => {
  const day1 = new Date(2026, 11, 1, 9).getTime();
  const day2 = new Date(2026, 11, 2, 9).getTime();
  const taps = [...run(day1, 20, { e: 1 }), ...run(day1 + 3600e3, 15, { e: 2 }), ...run(day2, 20, { e: 3 }), ...run(day2 + 1e6, 3, { e: 4 })];
  const byDay = progressSeries(taps, { by: 'day' });
  assert.deepEqual(byDay.map((p) => p.key), [dayKey(day1), dayKey(day2)]);
  assert.equal(byDay[0].letters, 35);
  assert.equal(byDay[1].letters, 23);
  const byEx = progressSeries(taps, { by: 'session' });
  assert.deepEqual(byEx.map((p) => p.key), ['1', '2', '3'], `exercise with < ${MIN_LETTERS} letters dropped`);
});

test('older taps without an exercise fall back to the visit', () => {
  const taps = [...run(0, 12, { s: 7 }), ...run(1e6, 12, { s: 8 })];
  assert.deepEqual(progressSeries(taps, { by: 'session' }).map((p) => p.key), ['s7', 's8']);
});

test('weak letter count is cumulative up to each point', () => {
  const day1 = new Date(2026, 11, 1, 9).getTime();
  const day2 = new Date(2026, 11, 2, 9).getTime();
  const bad = run(day1, 12, { miss: { 0: 's', 1: 's', 2: 's' } });
  const good = run(day2, 40);
  const s = progressSeries([...bad, ...good]);
  assert.equal(s[0].weakLetters, 1);
  assert.equal(s[1].weakLetters, 0, 'cleaned up by later clean taps');
  assert.deepEqual(trend(s, 'weakLetters'), { first: 1, last: 0, change: -1 });
});
