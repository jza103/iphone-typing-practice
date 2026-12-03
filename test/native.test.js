import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeLayout } from '../src/layout.js';
import { readKeystroke, typedText, normalizeChar, isNativeSlip, nativeTap, settingsLabel } from '../src/native.js';
import { alignSeries, letterMissRates, bucketStats } from '../src/progress.js';

const layout = computeLayout(414, { bar: true });

test('reads one typed character, a delete, or something else from the text box', () => {
  assert.deepEqual(readKeystroke('The', 'The '), { type: 'char', ch: ' ' });
  assert.deepEqual(readKeystroke('', 'T'), { type: 'char', ch: 'T' });
  assert.deepEqual(readKeystroke('the', 'The q'.slice(0, 4)), { type: 'char', ch: ' ' }, 'case changes from iOS are fine');
  assert.deepEqual(readKeystroke('The q', 'The '), { type: 'delete' });
  assert.deepEqual(readKeystroke('The q', 'The quick '), { type: 'other' }, 'a prediction');
  assert.deepEqual(readKeystroke('teh', 'the '), { type: 'other' }, 'an autocorrect swap');
});

test('the box shows the typed prefix, capitalized like a sentence', () => {
  assert.equal(typedText('the quick', 0), '');
  assert.equal(typedText('the quick', 5), 'The q');
  assert.equal(normalizeChar('T'), 't');
  assert.equal(normalizeChar(' '), ' ');
});

test('a neighboring letter is an aim miss; a far-off one is a spelling slip', () => {
  assert.equal(isNativeSlip(layout, 'e', 'e'), false);
  assert.equal(isNativeSlip(layout, 'e', 'r'), false, 'right next to it');
  assert.equal(isNativeSlip(layout, 'e', 'd'), false, 'row below, touching');
  assert.equal(isNativeSlip(layout, 'e', 't'), true, 'two keys over');
  assert.equal(isNativeSlip(layout, 'o', 'a'), true);
  assert.equal(isNativeSlip(layout, 'a', '1'), true, 'not a letter at all');
  assert.equal(isNativeSlip(layout, ' ', 'b'), false, 'space is right under b');
});

test('logs a keystroke like a tap, with the iOS settings and no position', () => {
  const t = nativeTap({ layout, intendedChar: ' ', gotChar: 'n', firstTry: true, t: 5, s: 1, e: 2, hand: 'left', settings: { predictive: true, autocorrect: false } });
  assert.deepEqual(t, { t: 5, s: 1, e: 2, intended: 'space', registered: 'n', f: 1, h: 'left', kb: 'ios', ac: 0, pr: 1, slip: 0 });
  assert.equal(settingsLabel(t), 'Predictive on, autocorrect off');
});

test('stats work on keystrokes without positions', () => {
  const taps = [];
  for (let i = 0; i < 20; i++) taps.push({ t: i * 200, s: 1, f: 1, intended: 'e', registered: i < 2 ? 'r' : 'e', slip: 0 });
  taps.push({ t: 4200, s: 1, f: 1, intended: 'a', registered: 'o', slip: 1 });
  const st = bucketStats(taps);
  assert.equal(st.letters, 21);
  assert.equal(st.aimMisses, 2);
  assert.equal(st.slips, 1);
  assert.equal(st.offset, null);
  const rates = letterMissRates(taps);
  assert.equal(rates[0].letter, 'e');
  assert.equal(rates[0].misses, 2);
});

test('lines up two series on one axis, oldest first', () => {
  const a = [{ key: 'd1', start: 1 }, { key: 'd3', start: 30 }];
  const b = [{ key: 'd2', start: 20 }, { key: 'd3', start: 25 }];
  const rows = alignSeries(a, b);
  assert.deepEqual(rows.map((r) => r.key), ['d1', 'd2', 'd3']);
  assert.equal(rows[0].b, null);
  assert.equal(rows[1].a, null);
  assert.equal(rows[2].start, 25);
  assert.ok(rows[2].a && rows[2].b);
});
