// Typing session state machine (no DOM).
//
// "Stop on error" style: a wrong key is recorded as a miss and the cursor
// stays put until the right key is hit. That keeps the intended key of every
// tap unambiguous, which is what the tap debugger needs.
//
// Accuracy is per letter, not per tap: only the first wrong tap at a position
// counts. Extra taps while stuck (usually you carrying on with the next
// letters of the word) don't lower it again.
//
// With `repeatMisses: n`, finishing a word that had a miss inserts n more
// copies of it right after, to retype. Missing a letter in one of those copies
// adds one more copy, so you always end with n clean repeats.

import { wpm, accuracy } from './stats.js';

export class Session {
  constructor(text, { now = () => Date.now(), repeatMisses = 0, onWord = null } = {}) {
    this.text = text;
    this.onWord = onWord; // (word, missed) => void, called as each word is finished
    this.now = now;
    this.repeatMisses = repeatMisses;
    this.pos = 0;
    this.taps = 0;
    this.startedAt = null;
    this.endedAt = null;
    this.errorsAt = new Set(); // positions where the first tap was wrong
    this.slipsAt = new Set(); // ...of which the wrong tap was a spelling slip, not an aim miss
    this.repeats = []; // [start, end) ranges of inserted retype words
  }

  get expected() {
    return this.pos < this.text.length ? this.text[this.pos] : null;
  }

  get done() {
    return this.pos >= this.text.length;
  }

  /** True when the current letter already has a miss (you're stuck on it). */
  get stuck() {
    return this.errorsAt.has(this.pos);
  }

  /**
   * Feed one registered character. Returns { ok, intended, firstTry }, where
   * firstTry is false for taps made while already stuck on this letter.
   * Pass { slip: true } when a wrong tap was a spelling slip rather than an
   * aim miss: the word still counts as missed (and gets retyped), but it's
   * reported separately from aim misses.
   * Returns null (and ignores the input) once the session is finished.
   */
  input(ch, { slip = false } = {}) {
    if (this.done) return null;
    if (this.startedAt === null) this.startedAt = this.now();
    const intended = this.expected;
    const firstTry = !this.stuck;
    this.taps += 1;
    const ok = ch === intended;
    if (ok) {
      this.pos += 1;
      this.wordFinished();
      if (this.done) this.endedAt = this.now();
    } else if (firstTry) {
      this.errorsAt.add(this.pos);
      if (slip) this.slipsAt.add(this.pos);
    }
    return { ok, intended, firstTry };
  }

  /** Called after each advance: report a finished word and queue retypes if it was missed. */
  wordFinished() {
    const end = this.pos;
    const atWordEnd = this.text[end - 1] !== ' ' && (end === this.text.length || this.text[end] === ' ');
    if (!atWordEnd) return;
    const start = this.text.lastIndexOf(' ', end - 1) + 1;
    let missed = false;
    for (let i = start; i < end; i++) if (this.errorsAt.has(i)) missed = true;
    this.onWord?.(this.text.slice(start, end), missed);
    if (!missed || !this.repeatMisses) return;

    const word = this.text.slice(start, end);
    const isRepeat = this.repeats.some(([a, b]) => a === start && b === end);
    const copies = isRepeat ? 1 : this.repeatMisses;
    const insert = ` ${word}`.repeat(copies);
    this.text = this.text.slice(0, end) + insert + this.text.slice(end);
    this.repeats = this.repeats.map(([a, b]) => (a >= end ? [a + insert.length, b + insert.length] : [a, b]));
    for (let i = 0; i < copies; i++) {
      const a = end + 1 + i * (word.length + 1);
      this.repeats.push([a, a + word.length]);
    }
  }

  /** Whether position i is inside an inserted retype word. */
  isRepeat(i) {
    return this.repeats.some(([a, b]) => i >= a && i < b);
  }

  elapsedMs() {
    if (this.startedAt === null) return 0;
    return (this.endedAt ?? this.now()) - this.startedAt;
  }

  stats() {
    // Letters attempted: everything typed, plus the current one if it's been missed.
    const attempted = this.pos + (this.stuck ? 1 : 0);
    const errors = this.errorsAt.size;
    return {
      wpm: wpm(this.pos, this.elapsedMs()),
      accuracy: accuracy(attempted - errors, attempted),
      taps: this.taps,
      misses: errors - this.slipsAt.size, // aim misses
      slips: this.slipsAt.size, // spelling slips
    };
  }
}
