// Backup files: everything the app stores, in one JSON file, and merging a
// backup back in. Pure functions, no DOM.

export const BACKUP_APP = 'tap-trainer';
export const BACKUP_VERSION = 1;

export function makeBackup({ taps, native = [], words, lastExercise, prefs, build }, now = new Date()) {
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    build: build ?? null,
    taps,
    native, // keystrokes from the iOS keyboard test (no positions)
    words,
    lastExercise: lastExercise ?? null,
    prefs: prefs ?? null,
  };
}

/**
 * Accepts a backup file's parsed JSON. Also accepts the older "Export JSON"
 * format, which was a bare array of taps. Throws with a readable message if
 * it isn't one of ours.
 */
export function parseBackup(data) {
  if (Array.isArray(data)) return { taps: data.filter(isTap), native: [], words: {}, lastExercise: null, prefs: null };
  if (!data || typeof data !== 'object' || data.app !== BACKUP_APP) {
    throw new Error('That file isn’t a Tap Trainer backup.');
  }
  if (data.version > BACKUP_VERSION) throw new Error('That backup is from a newer version. Update the app first.');
  return {
    taps: Array.isArray(data.taps) ? data.taps.filter(isTap) : [],
    native: Array.isArray(data.native) ? data.native.filter(isTap) : [],
    words: data.words && typeof data.words === 'object' ? data.words : {},
    lastExercise: data.lastExercise ?? null,
    prefs: data.prefs ?? null,
  };
}

function isTap(t) {
  return t && typeof t === 'object' && typeof t.intended === 'string' && typeof t.registered === 'string';
}

const tapKey = (t) => `${t.t}|${t.intended}|${t.registered}|${t.x}|${t.y}`;

/** Union of two tap logs without duplicates, oldest first. */
export function mergeTaps(current, incoming) {
  const seen = new Set(current.map(tapKey));
  const out = current.slice();
  let added = 0;
  for (const t of incoming) {
    const k = tapKey(t);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    added += 1;
  }
  out.sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
  return { taps: out, added };
}

/**
 * Merge word stats ({ [hand]: { [word]: { n, m, h } } }). For a word both
 * sides know, keep whichever has more tries (it includes the other's history
 * if they came from the same device; otherwise it's the better sample).
 */
export function mergeWords(current, incoming) {
  const out = structuredClone(current || {});
  for (const [hand, words] of Object.entries(incoming || {})) {
    if (!words || typeof words !== 'object') continue;
    out[hand] ||= {};
    for (const [word, e] of Object.entries(words)) {
      if (!e || typeof e.n !== 'number') continue;
      const mine = out[hand][word];
      if (!mine || e.n > mine.n) out[hand][word] = { n: e.n, m: e.m ?? 0, h: String(e.h ?? '') };
    }
  }
  return out;
}

export function backupFilename(now = new Date()) {
  return `tap-trainer-backup-${now.toISOString().slice(0, 10)}.json`;
}
