// "iOS keyboard" test mode: you type in a real text box with the phone's own
// keyboard, so there are no touch positions, only the letters iOS produced.
// Pure helpers (no DOM) for reading keystrokes from the text box and logging
// them in the same shape as the app keyboard's taps, so the Progress tab can
// compare the two.

import { classifyMiss, keyForChar } from './layout.js';

/**
 * What changed in the text box, given the text it held before (only ever the
 * correctly typed prefix) and what it holds now.
 * - { type: 'char', ch }  one character was added at the end
 * - { type: 'delete' }    something was deleted
 * - { type: 'other' }     anything else: a prediction tapped, an autocorrect
 *                          swap, a paste, iOS's double-space period
 */
export function readKeystroke(before, after) {
  if (after.length === before.length + 1 && after.slice(0, before.length).toLowerCase() === before.toLowerCase()) {
    return { type: 'char', ch: after[after.length - 1] };
  }
  if (after.length < before.length && before.toLowerCase().startsWith(after.toLowerCase())) return { type: 'delete' };
  return { type: 'other' };
}

/** What the text box should show: the text typed so far, capitalized like a sentence. */
export function typedText(text, pos) {
  const s = text.slice(0, pos);
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** The character to feed the session: iOS capitalizes on its own, so case doesn't matter. */
export function normalizeChar(ch) {
  if (ch === ' ') return ' ';
  if (ch === '’' || ch === '‘') return "'";
  return ch.toLowerCase();
}

/**
 * Whether a wrong letter was a spelling slip rather than an aim miss. With no
 * touch position, we judge by where the letter you got sits on the keyboard:
 * a key touching the one you needed is an aim miss (the kind iOS's key
 * resizing could cause or prevent); anything further away is a slip.
 */
export function isNativeSlip(layout, intendedChar, gotChar) {
  if (gotChar === intendedChar) return false;
  const want = keyForChar(layout, intendedChar);
  const got = keyForChar(layout, gotChar);
  if (!want || !got) return true;
  return classifyMiss(layout, want, got.x + got.w / 2, got.y + got.h / 2) === 'slip';
}

/** A log entry for one keystroke, shaped like an app-keyboard tap minus the position. */
export function nativeTap({ layout, intendedChar, gotChar, firstTry, t, s, e, hand, settings }) {
  const want = keyForChar(layout, intendedChar);
  const got = keyForChar(layout, gotChar);
  return {
    t,
    s,
    e,
    intended: want?.id ?? intendedChar,
    registered: got?.id ?? gotChar,
    f: firstTry ? 1 : 0,
    h: hand,
    kb: 'ios',
    ac: settings.autocorrect ? 1 : 0,
    pr: settings.predictive ? 1 : 0,
    slip: isNativeSlip(layout, intendedChar, gotChar) ? 1 : 0,
  };
}

/** Short description of the iOS settings a keystroke was typed with. */
export function settingsLabel({ pr, ac }) {
  return `Predictive ${pr ? 'on' : 'off'}, autocorrect ${ac ? 'on' : 'off'}`;
}
