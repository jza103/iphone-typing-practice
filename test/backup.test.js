import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBackup, parseBackup, mergeTaps, mergeWords, backupFilename } from '../src/backup.js';

const tap = (t, intended = 'a', registered = 'a', x = 10, y = 20) => ({ t, intended, registered, x, y, dx: 0, dy: 0 });

test('backup round-trips', () => {
  const b = makeBackup({ taps: [tap(1)], words: { both: { hi: { n: 2, m: 1, h: '10' } } }, prefs: { hand: 'left' } }, new Date('2026-12-03T00:00:00Z'));
  const back = parseBackup(JSON.parse(JSON.stringify(b)));
  assert.equal(b.exportedAt, '2026-12-03T00:00:00.000Z');
  assert.deepEqual(back.taps, [tap(1)]);
  assert.deepEqual(back.words.both.hi, { n: 2, m: 1, h: '10' });
});

test('accepts the old bare-array export and rejects strangers', () => {
  assert.equal(parseBackup([tap(1), { nope: 1 }]).taps.length, 1);
  assert.throws(() => parseBackup({ hello: 'world' }), /isn’t a Tap Trainer backup/);
  assert.throws(() => parseBackup({ app: 'tap-trainer', version: 99 }), /newer version/);
});

test('merging taps skips duplicates and keeps time order', () => {
  const mine = [tap(1), tap(3)];
  const theirs = [tap(2), tap(3), tap(4, 'b', 'n')];
  const { taps, added } = mergeTaps(mine, theirs);
  assert.equal(added, 2);
  assert.deepEqual(taps.map((t) => t.t), [1, 2, 3, 4]);
  assert.equal(mergeTaps(taps, theirs).added, 0, 'restoring twice adds nothing');
});

test('merging words keeps the entry with more tries', () => {
  const mine = { both: { hi: { n: 5, m: 1, h: '00001' } } };
  const theirs = { both: { hi: { n: 3, m: 3, h: '111' }, yo: { n: 1, m: 0, h: '0' } }, left: { ok: { n: 2, m: 2, h: '11' } } };
  const out = mergeWords(mine, theirs);
  assert.deepEqual(out.both.hi, { n: 5, m: 1, h: '00001' });
  assert.deepEqual(out.both.yo, { n: 1, m: 0, h: '0' });
  assert.deepEqual(out.left.ok, { n: 2, m: 2, h: '11' });
  assert.deepEqual(mine.both.yo, undefined, 'does not mutate the original');
});

test('filename', () => {
  assert.equal(backupFilename(new Date('2026-12-03T10:00:00Z')), 'tap-trainer-backup-2026-12-03.json');
});
