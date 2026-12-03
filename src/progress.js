// Progress over time, computed from the tap log (so it works for all existing
// history). Pure functions, no DOM.

import { isSlipTap } from './layout.js';
import { weakLetters } from './weakness.js';

export const MIN_LETTERS = 10; // buckets with fewer first-try letters are too noisy to plot
const MAX_GAP_MS = 3000; // pauses longer than this don't count as typing time

const isFirstTry = (t) => t.f !== 0;

/** Local calendar day, e.g. "2026-12-03". */
export function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Words per minute from a run of taps: letters that advanced (hits), over the
 * time spent typing. Gaps over MAX_GAP_MS (reading, switching tabs) and gaps
 * between different visits are left out.
 */
export function wpmFromTaps(taps) {
  const sorted = [...taps].sort((a, b) => a.t - b.t);
  let ms = 0;
  let chars = 0;
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i];
    if (t.registered === t.intended) chars += 1;
    if (i > 0) {
      const prev = sorted[i - 1];
      const dt = t.t - prev.t;
      if (dt > 0 && dt <= MAX_GAP_MS && prev.s === t.s) ms += dt;
    }
  }
  if (ms < 5000) return null;
  return chars / 5 / (ms / 60000);
}

/** Stats for one bucket of taps. */
export function bucketStats(taps) {
  const first = taps.filter(isFirstTry);
  const letters = first.length;
  const slips = first.filter(isSlipTap).length;
  const wrong = first.filter((t) => t.registered !== t.intended).length;
  const aimMisses = wrong - slips;
  const aimTaps = taps.filter((t) => !isSlipTap(t) && typeof t.dx === 'number');
  const offset = aimTaps.length ? aimTaps.reduce((s, t) => s + Math.hypot(t.dx, t.dy), 0) / aimTaps.length : null;
  return {
    letters,
    wpm: wpmFromTaps(taps),
    accuracy: letters ? ((letters - wrong) / letters) * 100 : null,
    aimPer100: letters ? (aimMisses / letters) * 100 : null,
    slipsPer100: letters ? (slips / letters) * 100 : null,
    aimMisses,
    slips,
    offset,
  };
}

/**
 * Group taps into days or sessions (an exercise; older taps without one fall
 * back to the app visit) and compute stats for each, oldest first. Also
 * counts weak letters as they stood at the end of each bucket.
 */
export function progressSeries(taps, { by = 'day' } = {}) {
  const sorted = [...taps].filter((t) => typeof t.t === 'number').sort((a, b) => a.t - b.t);
  const groups = new Map();
  for (const t of sorted) {
    const key = by === 'day' ? dayKey(t.t) : String(t.e ?? `s${t.s}`);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  const out = [];
  let upto = 0;
  for (const [key, list] of groups) {
    const stats = bucketStats(list);
    const end = list[list.length - 1].t;
    while (upto < sorted.length && sorted[upto].t <= end) upto++;
    if (stats.letters < MIN_LETTERS) continue;
    out.push({ key, start: list[0].t, end, ...stats, weakLetters: weakLetters(sorted.slice(0, upto).filter((t) => !isSlipTap(t))).length });
  }
  return out;
}

/** Change from the first to the last point, ignoring nulls. */
export function trend(series, field) {
  const vals = series.map((p) => p[field]).filter((v) => v != null);
  if (vals.length < 2) return null;
  return { first: vals[0], last: vals[vals.length - 1], change: vals[vals.length - 1] - vals[0] };
}

/**
 * Line up two series (e.g. app keyboard and iOS keyboard) on one x-axis:
 * every bucket either has, oldest first, with null where one side has none.
 */
export function alignSeries(a, b) {
  const map = new Map();
  for (const [side, series] of [['a', a], ['b', b]]) {
    for (const p of series) {
      const row = map.get(p.key) ?? { key: p.key, start: p.start, a: null, b: null };
      row[side] = p;
      row.start = Math.min(row.start, p.start);
      map.set(p.key, row);
    }
  }
  return [...map.values()].sort((x, y) => x.start - y.start);
}

/** First-try miss rate per letter, worst first (letters with at least `min` tries). */
export function letterMissRates(taps, { min = 5, aimOnly = true } = {}) {
  const by = new Map();
  for (const t of taps) {
    if (!isFirstTry(t) || t.intended.length !== 1) continue;
    const e = by.get(t.intended) ?? { letter: t.intended, tries: 0, misses: 0 };
    e.tries += 1;
    if (t.registered !== t.intended && !(aimOnly && isSlipTap(t))) e.misses += 1;
    by.set(t.intended, e);
  }
  return [...by.values()]
    .filter((e) => e.tries >= min)
    .map((e) => ({ ...e, rate: e.misses / e.tries }))
    .sort((x, y) => y.rate - x.rate || y.tries - x.tries);
}
