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
