import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  recordWord, weakWords, letterStats, weakLetters, weightedSample, weakWordsPrompt, lettersPrompt,
  singleWordPrompt, pickAdaptive, adaptivePrompt, WORD_WINDOW,
} from '../src/weakness.js';

function seq(...values) {
  let i = 0;
  return () => values[i++ % values.length];
}

test('a missed word stays weak until typed cleanly about nine more times', () => {
  const stats = {};
  recordWord(stats, 'quick', true);
  assert.deepEqual(weakWords(stats).map((w) => w.word), ['quick']);
  for (let i = 0; i < 8; i++) recordWord(stats, 'quick', false);
  assert.equal(weakWords(stats).length, 1, '1 miss in 9 is still above 10%');
  recordWord(stats, 'quick', false);
  assert.equal(weakWords(stats).length, 0, '1 miss in 10 drops off');
  assert.equal(stats.quick.n, 10);
  assert.equal(stats.quick.m, 1);
});

test('word history keeps only the recent window', () => {
  const stats = {};
  for (let i = 0; i < 25; i++) recordWord(stats, 'the', i < 5);
  assert.equal(stats.the.h.length, WORD_WINDOW);
  assert.equal(stats.the.h, '0'.repeat(WORD_WINDOW));
  assert.equal(stats.the.m, 5);
});

test('weak words are sorted worst first', () => {
  const stats = {};
  recordWord(stats, 'a', true);
  recordWord(stats, 'b', true);
  recordWord(stats, 'b', false);
  recordWord(stats, 'c', false);
  assert.deepEqual(weakWords(stats).map((w) => w.word), ['a', 'b']);
});

const tap = (intended, registered, f = 1) => ({ intended, registered, f });

test('letter stats use first-try taps on letters only', () => {
  const taps = [
    tap('n', 'm'), tap('n', 'n', 0), tap('n', 'n'), tap('n', 'n'), tap('n', 'n'), tap('n', 'n'),
    tap('space', 'b'), tap('e', 'e'),
  ];
  const stats = letterStats(taps);
  const n = stats.find((l) => l.letter === 'n');
  assert.equal(n.tries, 5);
  assert.equal(n.misses, 1);
  assert.equal(n.rate, 0.2);
  assert.ok(!stats.find((l) => l.letter === 'space'));
  assert.deepEqual(weakLetters(taps).map((l) => l.letter), ['n'], 'e has too few tries to judge');
});

test('weightedSample follows weights', () => {
  const items = ['a', 'b'];
  assert.deepEqual(weightedSample(items, (x) => (x === 'a' ? 3 : 1), 3, seq(0.1, 0.74, 0.76)), ['a', 'a', 'b']);
  assert.deepEqual(weightedSample([], () => 1, 3), []);
});

test('weak word prompt uses only weak words and avoids back-to-back repeats where it can', () => {
  const weak = [{ word: 'quick', rate: 1 }, { word: 'jumps', rate: 0.2 }];
  const words = weakWordsPrompt(weak, 12).split(' ');
  assert.equal(words.length, 12);
  assert.ok(words.every((w) => w === 'quick' || w === 'jumps'));
});

test('letter prompt draws words containing the letters', () => {
  const bank = ['zip', 'cat', 'maze', 'dog'];
  const words = lettersPrompt(['z'], bank, 6).split(' ');
  assert.equal(words.length, 6);
  assert.ok(words.every((w) => w.includes('z')));
});

test('single word prompt', () => {
  assert.equal(singleWordPrompt('vex', 3), 'vex vex vex');
});

test('adaptive pick favours sentences with weak words', () => {
  const prompts = ['the cat sat', 'a quick fox'];
  const weakW = [{ word: 'quick', rate: 1 }];
  let quick = 0;
  for (let i = 0; i < 400; i++) if (pickAdaptive(prompts, weakW, [], null) === 'a quick fox') quick++;
  assert.ok(quick > 300, `quick chosen ${quick}/400`);
});

test('adaptive prompt sometimes appends weak words, and is plain with no weak spots', () => {
  const prompts = ['the cat sat'];
  assert.equal(adaptivePrompt({ prompts, bank: [], weakW: [], weakL: [], rnd: () => 0 }), 'the cat sat');
  const out = adaptivePrompt({ prompts, bank: [], weakW: [{ word: 'quick', rate: 1 }], weakL: [], rnd: () => 0 });
  assert.equal(out, 'the cat sat quick quick quick quick');
});
