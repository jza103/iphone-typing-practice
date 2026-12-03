// Typing session state machine (no DOM).
//
// "Stop on error" style: a wrong key is recorded as a miss and the cursor
// stays put until the right key is hit. That keeps the intended key of every
// tap unambiguous, which is what the tap debugger needs.

import { wpm, accuracy } from './stats.js';

export class Session {
  constructor(text, now = () => Date.now()) {
    this.text = text;
    this.now = now;
    this.pos = 0;
    this.taps = 0;
    this.correct = 0;
    this.startedAt = null;
    this.endedAt = null;
    this.errorsAt = new Set();
  }

  get expected() {
    return this.pos < this.text.length ? this.text[this.pos] : null;
  }

  get done() {
    return this.pos >= this.text.length;
  }

  /**
   * Feed one registered character. Returns { ok, intended }.
   * Returns null (and ignores the input) once the session is finished.
   */
  input(ch) {
    if (this.done) return null;
    if (this.startedAt === null) this.startedAt = this.now();
    const intended = this.expected;
    this.taps += 1;
    const ok = ch === intended;
    if (ok) {
      this.correct += 1;
      this.pos += 1;
      if (this.done) this.endedAt = this.now();
    } else {
      this.errorsAt.add(this.pos);
    }
    return { ok, intended };
  }

  elapsedMs() {
    if (this.startedAt === null) return 0;
    return (this.endedAt ?? this.now()) - this.startedAt;
  }

  stats() {
    return {
      wpm: wpm(this.pos, this.elapsedMs()),
      accuracy: accuracy(this.correct, this.taps),
      taps: this.taps,
      misses: this.taps - this.correct,
    };
  }
}
