// Tracks which letters and words you miss, and builds practice text that
// leans on them until they're rarely missed. Pure functions, no DOM.
//
// "Recent" is what matters: a word is judged on its last WORD_WINDOW tries and
// a letter on its last LETTER_WINDOW first-try taps. Something is "weak" while
// its recent miss rate is above WEAK_RATE, so one miss keeps a word on the list
// until you've typed it cleanly about nine more times.

export const WORD_WINDOW = 10;
export const LETTER_WINDOW = 40;
export const WEAK_RATE = 0.1;
export const MIN_LETTER_TRIES = 5;

// ---------- words ----------

/** Record one finished word. `stats` is { [word]: { n, m, h } }; h = recent '1'/'0' (miss/clean), newest last. */
export function recordWord(stats, word, missed) {
  if (!word) return stats;
  const e = stats[word] || { n: 0, m: 0, h: '' };
  e.n += 1;
  if (missed) e.m += 1;
  e.h = (e.h + (missed ? '1' : '0')).slice(-WORD_WINDOW);
  stats[word] = e;
  return stats;
}

export function recentRate(history) {
  if (!history.length) return 0;
  let misses = 0;
  for (const c of history) if (c === '1') misses += 1;
  return misses / history.length;
}

/** Words with a recent miss rate above WEAK_RATE, worst first. */
export function weakWords(stats) {
  return Object.entries(stats)
    .map(([word, e]) => ({ word, tries: e.n, misses: e.m, history: e.h, rate: recentRate(e.h) }))
    .filter((w) => w.rate > WEAK_RATE)
    .sort((a, b) => b.rate - a.rate || b.misses - a.misses || a.word.localeCompare(b.word));
}

// ---------- letters ----------

/**
 * Letter stats from the tap log. Uses only first-try taps (t.f !== 0) on
 * letter keys, newest LETTER_WINDOW per letter.
 */
export function letterStats(taps) {
  const by = new Map();
  for (const t of taps) {
    if (t.intended.length !== 1 || t.f === 0) continue;
    if (!by.has(t.intended)) by.set(t.intended, []);
    by.get(t.intended).push(t.registered === t.intended ? '0' : '1');
  }
  const out = [];
  for (const [letter, all] of by) {
    const h = all.slice(-LETTER_WINDOW).join('');
    out.push({ letter, tries: all.length, misses: all.filter((c) => c === '1').length, history: h, rate: recentRate(h) });
  }
  return out.sort((a, b) => b.rate - a.rate || a.letter.localeCompare(b.letter));
}

export function weakLetters(taps) {
  return letterStats(taps).filter((l) => l.history.length >= MIN_LETTER_TRIES && l.rate > WEAK_RATE / 2);
}

// ---------- building practice text ----------

/** Pick `n` items with probability proportional to weight(item), with replacement. */
export function weightedSample(items, weight, n, rnd = Math.random) {
  const ws = items.map(weight);
  const total = ws.reduce((a, b) => a + b, 0);
  const out = [];
  if (!items.length || total <= 0) return out;
  for (let k = 0; k < n; k++) {
    let r = rnd() * total;
    let i = 0;
    while (i < items.length - 1 && r >= ws[i]) r -= ws[i++];
    out.push(items[i]);
  }
  return out;
}

function noAdjacentDupes(words, rnd) {
  // Shuffle a little so the same word doesn't appear twice in a row.
  for (let i = 1; i < words.length; i++) {
    if (words[i] === words[i - 1]) {
      const j = words.findIndex((w, k) => k > i && w !== words[i]);
      if (j > 0) [words[i], words[j]] = [words[j], words[i]];
    }
  }
  return words;
}

/** A prompt of ~`length` words drawn from your weak words (worse = more often). */
export function weakWordsPrompt(weak, length = 10, rnd = Math.random) {
  const words = weightedSample(weak, (w) => 0.2 + w.rate, length, rnd).map((w) => w.word);
  return noAdjacentDupes(words, rnd).join(' ');
}

/** Words from `bank` that contain any of `letters`, more of them = more likely. */
export function lettersPrompt(letters, bank, length = 10, rnd = Math.random, rates = {}) {
  const set = new Set(letters);
  const pool = bank.filter((w) => [...w].some((c) => set.has(c)));
  if (!pool.length) return letters.join(' ');
  const weight = (w) => [...w].reduce((s, c) => s + (set.has(c) ? 1 + 4 * (rates[c] ?? 0) : 0), 0);
  return noAdjacentDupes(weightedSample(pool, weight, length, rnd), rnd).join(' ');
}

/** Practise a single word: it, `times` times. */
export function singleWordPrompt(word, times = 6) {
  return Array(times).fill(word).join(' ');
}

/**
 * Choose a sentence, favouring ones that contain your weak words and letters.
 * Each weak word in a sentence adds a lot of weight; each weak letter a bit.
 */
export function pickAdaptive(prompts, weakW, weakL, exclude, rnd = Math.random) {
  const wordRate = new Map(weakW.map((w) => [w.word, w.rate]));
  const letterRate = new Map(weakL.map((l) => [l.letter, l.rate]));
  const pool = prompts.length > 1 ? prompts.filter((p) => p !== exclude) : prompts;
  const weight = (p) => {
    let w = 1;
    for (const word of p.split(' ')) w += 6 * (wordRate.get(word) ?? 0);
    for (const c of p) w += 0.5 * (letterRate.get(c) ?? 0);
    return w;
  };
  return weightedSample(pool, weight, 1, rnd)[0];
}

/**
 * Mixed practice used by Sentences mode when you have weak spots: an adaptive
 * sentence, and with probability `mixRate` a short run of weak words after it.
 */
export function adaptivePrompt({ prompts, bank, weakW, weakL, exclude, rnd = Math.random, mixRate = 0.5 }) {
  const sentence = pickAdaptive(prompts, weakW, weakL, exclude, rnd);
  if (!weakW.length && !weakL.length) return sentence;
  if (rnd() >= mixRate) return sentence;
  const extra = weakW.length
    ? weakWordsPrompt(weakW, 4, rnd)
    : lettersPrompt(weakL.map((l) => l.letter), bank, 4, rnd, Object.fromEntries(weakL.map((l) => [l.letter, l.rate])));
  return `${sentence} ${extra}`;
}
