// Persist taps in localStorage on this device only.

const KEY = 'typing-trainer.taps.v1';
const MAX_TAPS = 5000;

export function loadTaps(store = globalThis.localStorage) {
  try {
    const raw = store?.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveTaps(taps, store = globalThis.localStorage) {
  try {
    const trimmed = taps.length > MAX_TAPS ? taps.slice(taps.length - MAX_TAPS) : taps;
    store?.setItem(KEY, JSON.stringify(trimmed));
    return trimmed;
  } catch {
    return taps;
  }
}

export function clearTaps(store = globalThis.localStorage) {
  try {
    store?.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export { MAX_TAPS };

// Per-word history for weak-word tracking: { [word]: { n, m, h } }.
const WORDS_KEY = 'typing-trainer.words.v1';

export function loadWordStats(store = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(store?.getItem(WORDS_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveWordStats(stats, store = globalThis.localStorage) {
  try {
    store?.setItem(WORDS_KEY, JSON.stringify(stats));
  } catch {
    /* ignore */
  }
}

export function clearWordStats(store = globalThis.localStorage) {
  try {
    store?.removeItem(WORDS_KEY);
  } catch {
    /* ignore */
  }
}

// Keystrokes typed with the real iOS keyboard (no positions), kept apart from
// the app keyboard's taps so the two can be compared.
const NATIVE_KEY = 'typing-trainer.native.v1';

export function loadNative(store = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(store?.getItem(NATIVE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveNative(taps, store = globalThis.localStorage) {
  try {
    const trimmed = taps.length > MAX_TAPS ? taps.slice(taps.length - MAX_TAPS) : taps;
    store?.setItem(NATIVE_KEY, JSON.stringify(trimmed));
    return trimmed;
  } catch {
    return taps;
  }
}

export function clearNative(store = globalThis.localStorage) {
  try {
    store?.removeItem(NATIVE_KEY);
  } catch {
    /* ignore */
  }
}
