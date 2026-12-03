import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wpm, accuracy, summarizeByKey, summaryList, overallBias, describeOffset, topConfusions } from '../src/stats.js';

test('wpm uses 5 chars per word', () => {
  assert.equal(wpm(50, 60000), 10);
  assert.equal(wpm(25, 30000), 10);
  assert.equal(wpm(10, 0), 0);
});

test('accuracy', () => {
  assert.equal(accuracy(9, 10), 90);
  assert.equal(accuracy(0, 0), 100);
});

const taps = [
  { intended: 'n', registered: 'n', dx: 4, dy: 2 },
  { intended: 'n', registered: 'm', dx: 14, dy: 4 },
  { intended: 'n', registered: 'm', dx: 12, dy: 0 },
  { intended: 'a', registered: 'a', dx: -2, dy: -2 },
];

test('summarizeByKey groups by intended key', () => {
  const s = summarizeByKey(taps);
  const n = s.get('n');
  assert.equal(n.count, 3);
  assert.equal(n.misses, 2);
  assert.ok(Math.abs(n.missRate - 2 / 3) < 1e-9);
  assert.equal(n.meanDx, 10);
  assert.equal(n.meanDy, 2);
  assert.deepEqual(n.confusions, [['m', 2]]);
  assert.equal(n.missMeanDx, 13);
  assert.equal(n.missMeanDy, 2);
  assert.equal(s.get('a').misses, 0);
});

test('summaryList sorts by count', () => {
  assert.deepEqual(summaryList(taps).map((s) => s.key), ['n', 'a']);
});

test('overallBias averages every tap', () => {
  assert.deepEqual(overallBias(taps), { count: 4, meanDx: 7, meanDy: 1 });
  assert.deepEqual(overallBias([]), { count: 0, meanDx: 0, meanDy: 0 });
});

test('describeOffset', () => {
  assert.equal(describeOffset(3.21, 4), '3.2 pt right, 4.0 pt low');
  assert.equal(describeOffset(-2, -1.5), '2.0 pt left, 1.5 pt high');
  assert.equal(describeOffset(0.3, -0.2), 'centered');
});

test('topConfusions', () => {
  assert.deepEqual(topConfusions(taps), [{ intended: 'n', registered: 'm', count: 2 }]);
});
