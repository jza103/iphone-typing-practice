// Pure statistics helpers (no DOM), so they can be unit tested in Node.

/** Words per minute using the standard 5-characters-per-word convention. */
export function wpm(chars, ms) {
  if (!ms || ms <= 0) return 0;
  return chars / 5 / (ms / 60000);
}

/** Percentage of taps that registered the intended key. */
export function accuracy(correct, total) {
  if (!total) return 100;
  return (correct / total) * 100;
}

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/**
 * Summarise logged taps per intended key.
 *
 * Each tap looks like { intended, registered, dx, dy, keyW, keyH } where
 * dx/dy are the offset (px) of the touch from the center of the intended key.
 *
 * Returns a Map keyed by intended key id:
 *   { key, count, misses, missRate, meanDx, meanDy, confusions: [[id, n], ...] }
 * sorted by count (desc) when iterated via `summaryList`.
 */
export function summarizeByKey(taps) {
  const groups = new Map();
  for (const t of taps) {
    if (!groups.has(t.intended)) groups.set(t.intended, []);
    groups.get(t.intended).push(t);
  }
  const out = new Map();
  for (const [key, list] of groups) {
    const misses = list.filter((t) => t.registered !== t.intended);
    const conf = new Map();
    for (const m of misses) conf.set(m.registered, (conf.get(m.registered) || 0) + 1);
    out.set(key, {
      key,
      count: list.length,
      misses: misses.length,
      missRate: misses.length / list.length,
      meanDx: mean(list.map((t) => t.dx)),
      meanDy: mean(list.map((t) => t.dy)),
      // Where the misses alone land, which can differ a lot from all taps.
      missMeanDx: mean(misses.map((t) => t.dx)),
      missMeanDy: mean(misses.map((t) => t.dy)),
      confusions: [...conf.entries()].sort((a, b) => b[1] - a[1]),
    });
  }
  return out;
}

export function summaryList(taps) {
  return [...summarizeByKey(taps).values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** Average offset over all taps, plus how many taps it covers. */
export function overallBias(taps) {
  return {
    count: taps.length,
    meanDx: mean(taps.map((t) => t.dx)),
    meanDy: mean(taps.map((t) => t.dy)),
  };
}

/**
 * Plain-English description of an offset, e.g. "3.2 pt right, 4.0 pt low".
 * Offsets under `threshold` points in a direction are treated as centered.
 */
export function describeOffset(dx, dy, threshold = 1) {
  const parts = [];
  if (Math.abs(dx) >= threshold) parts.push(`${Math.abs(dx).toFixed(1)} pt ${dx > 0 ? 'right' : 'left'}`);
  if (Math.abs(dy) >= threshold) parts.push(`${Math.abs(dy).toFixed(1)} pt ${dy > 0 ? 'low' : 'high'}`);
  return parts.length ? parts.join(', ') : 'centered';
}

/** Most frequent intended → registered mistakes across all taps. */
export function topConfusions(taps, limit = 5) {
  const counts = new Map();
  for (const t of taps) {
    if (t.registered === t.intended) continue;
    const k = `${t.intended}→${t.registered}`;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([pair, n]) => {
      const [intended, registered] = pair.split('→');
      return { intended, registered, count: n };
    });
}
