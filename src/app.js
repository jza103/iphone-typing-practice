import { Keyboard } from './keyboard.js';
import { BUILD, describeBuild, isNewer } from './build.js';
import { progressSeries, trend, alignSeries, bucketStats, letterMissRates } from './progress.js';
import { readKeystroke, typedText, normalizeChar, isNativeSlip, nativeTap, settingsLabel } from './native.js';
import { lineChart } from './charts.js';
import { makeBackup, parseBackup, mergeTaps, mergeWords, backupFilename } from './backup.js';
import { keyById, center, classifyMiss, isSlipTap, computeLayout } from './layout.js';
import { Session } from './session.js';
import { PROMPTS, WORDS, DRILLS } from './prompts.js';
import {
  loadTaps, saveTaps, clearTaps, loadWordStats, saveWordStats, clearWordStats, loadNative, saveNative, clearNative,
} from './storage.js';
import {
  recordWord, weakWords, weakLetters, letterStats, weakWordsPrompt, lettersPrompt, singleWordPrompt, adaptivePrompt, WORD_WINDOW,
} from './weakness.js';
import { summaryList, overallBias, describeOffset, topConfusions, accuracy } from './stats.js';
import { drawTapMap, keyLabel } from './tapmap.js';

const $ = (sel) => document.querySelector(sel);

const state = {
  taps: loadTaps(),
  native: loadNative(), // keystrokes typed with the real iOS keyboard
  words: loadWordStats(),
  target: null, // { type: 'word' | 'letter', value } when practicing one item
  session: null,
  sessionId: Date.now(),
  source: 'sentences',
  focus: null,
  missesOnly: false,
  range: 'all',
  exercise: null, // the exercise in progress
  lastExercise: null, // the most recent exercise with taps (persisted)
};
try {
  state.lastExercise = JSON.parse(localStorage.getItem('typing-trainer.exercise.v1') || 'null');
} catch {
  /* private mode etc. */
}

let prefs = { showTaps: true, repeatMisses: 0, predictBar: true, hand: 'both', keyboard: 'app', iosPredictive: true, iosAutocorrect: true };
try {
  prefs = { ...prefs, ...JSON.parse(localStorage.getItem('typing-trainer.prefs') || '{}') };
} catch {
  /* private mode etc. */
}
function savePrefs() {
  try {
    localStorage.setItem('typing-trainer.prefs', JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

// ---------- hand mode ----------
// Taps and word history are kept separately for left thumb, right thumb and
// both thumbs, so feedback and practice follow how you're typing right now.
// Taps logged before hand modes existed count as "both".

const HAND_NAMES = { left: 'left thumb', right: 'right thumb', both: 'both thumbs' };

// Spelling slips (meant to hit the wrong key) are left out of aim stats.
function handTaps({ withSlips = false } = {}) {
  return state.taps.filter((t) => (t.h || 'both') === prefs.hand && (withSlips || !isSlipTap(t)));
}

function handWords() {
  if (!state.words[prefs.hand]) state.words[prefs.hand] = {};
  return state.words[prefs.hand];
}

// ---------- keyboard ----------

const kb = new Keyboard($('#keyboard'), handleTap);
kb.showTaps = prefs.showTaps;

function kbWidth() {
  return Math.min(document.documentElement.clientWidth, 430);
}

function handleTap({ key, x, y, downX, downY, layout }) {
  const s = state.session;
  if (!s || prefs.keyboard === 'ios') return;

  if (s.done) {
    if (key.id === 'return' || key.id === 'space') nextPrompt();
    return;
  }

  const intendedChar = s.expected;
  const intendedKey = layout.keys.find((k) => k.char === intendedChar);
  const registered = key.char ?? null;
  const slip = key.char !== intendedChar && classifyMiss(layout, intendedKey, x, y) === 'slip';

  // A deliberate press of a key that types nothing (shift to capitalize,
  // delete, return, 123, a prediction) isn't a miss: it lands well away from
  // the letter you need, so you clearly meant it. Shift toggles like iOS.
  // A non-letter key hit by accident right next to your target still counts.
  if (key.char == null && slip) {
    if (key.id === 'shift') kb.setShift(!kb.shift);
    return;
  }
  const result = s.input(registered, { slip });
  if (!result) return;

  // While stuck on a letter, wrong taps are usually you carrying on with the
  // word, not aiming at this key, so they'd pollute the tap map. Keep the
  // first attempt and the tap that finally hits it.
  const c = center(intendedKey);
  if (result.firstTry || result.ok) state.taps.push({
    t: Date.now(),
    s: state.sessionId,
    intended: intendedKey.id,
    registered: key.id,
    x: round(x),
    y: round(y),
    downX: round(downX),
    downY: round(downY),
    dx: round(x - c.x),
    dy: round(y - c.y),
    kbW: round(layout.width),
    keyW: round(intendedKey.w),
    keyH: round(intendedKey.h),
    f: result.firstTry ? 1 : 0,
    h: prefs.hand,
    e: state.exercise.id,
    ...(slip ? { slip: 1 } : {}),
  });
  state.taps = saveTaps(state.taps);
  if (state.lastExercise?.id !== state.exercise.id || state.exercise.letters) {
    state.lastExercise = { ...state.exercise };
    saveLastExercise(state.lastExercise);
  }

  kb.flashTap({ x, y, downX, downY, ok: result.ok, slip, intendedKey });
  if (!result.ok) {
    $('#prompt').classList.remove('shake');
    void $('#prompt').offsetWidth;
    $('#prompt').classList.add('shake');
  }
  renderPrompt();
}

function suggestionsFor(text, pos) {
  const start = text.lastIndexOf(' ', pos - 1) + 1;
  const typed = text.slice(start, pos);
  const words = text.split(' ');
  const idx = text.slice(0, start).split(' ').length - 1;
  return [typed ? `“${typed}”` : '', words[idx] ?? '', words[idx + 1] ?? ''];
}

const round = (n) => Math.round(n * 10) / 10;

// ---------- practice ----------

function weakSpots() {
  return { weakW: weakWords(handWords()), weakL: weakLetters(handTaps()) };
}

function letterRates(weakL) {
  return Object.fromEntries(weakL.map((l) => [l.letter, l.rate]));
}

// Returns [text, note shown under the prompt].
function pickText() {
  const { weakW, weakL } = weakSpots();
  const exclude = state.session?.text;
  const sentences = () => adaptivePrompt({ prompts: PROMPTS, bank: WORDS, weakW, weakL, exclude });
  switch (state.source) {
    case 'sentences':
      return [sentences(), weakW.length || weakL.length ? 'Sentences lean towards your weak spots.' : ''];
    case 'weak-words':
      if (!weakW.length) return [sentences(), 'No weak words right now, so here’s a sentence.'];
      return [weakWordsPrompt(weakW, 10), `Practicing your ${weakW.length} weak word${weakW.length === 1 ? '' : 's'}.`];
    case 'weak-letters':
      if (!weakL.length) return [sentences(), 'No weak letters right now, so here’s a sentence.'];
      return [
        lettersPrompt(weakL.map((l) => l.letter), WORDS, 10, Math.random, letterRates(weakL)),
        `Words heavy on ${weakL.map((l) => l.letter.toUpperCase()).join(', ')}.`,
        weakL.map((l) => l.letter),
      ];
    case 'target': {
      const t = state.target;
      if (t.type === 'word') return [singleWordPrompt(t.value, 6), `Practicing only “${t.value}”.`];
      return [lettersPrompt([t.value], WORDS, 8), `Practicing only the letter ${t.value.toUpperCase()}.`, [t.value]];
    }
    default:
      return [DRILLS[state.source], ''];
  }
}

function onWord(word, missed) {
  // Weak words track the app keyboard, where we can see your aim.
  if (prefs.keyboard === 'ios') return;
  recordWord(handWords(), word, missed);
  saveWordStats(state.words);
}

// ---------- exercises ----------
// An exercise is a run of prompts with the same source and hand. Every tap is
// tagged with its exercise id (e), so the tap map can show just the last one.
// For letter drills it also remembers which letters were being drilled.

const EXERCISE_KEY = 'typing-trainer.exercise.v1';

function saveLastExercise(ex) {
  try {
    localStorage.setItem(EXERCISE_KEY, JSON.stringify(ex));
  } catch {
    /* ignore */
  }
}

function exerciseLabel() {
  if (state.source === 'target') {
    const t = state.target;
    return t.type === 'word' ? `“${t.value}”` : `letter ${t.value.toUpperCase()}`;
  }
  return $(`#source option[value="${state.source}"]`)?.textContent ?? state.source;
}

function startExercise() {
  const label = exerciseLabel() + (prefs.keyboard === 'ios' ? ' (iOS keyboard)' : '');
  state.exercise = { id: Date.now(), label, letters: null, hand: prefs.hand, kb: prefs.keyboard };
}

function nextPrompt() {
  if (!state.exercise) startExercise();
  const [text, note, letters] = pickText();
  if (letters) state.exercise.letters = [...new Set([...(state.exercise.letters || []), ...letters])].sort();
  state.session = new Session(text, { repeatMisses: prefs.repeatMisses, onWord });
  $('#source-note').textContent = note;
  renderPrompt();
}

function practiceTarget(type, value) {
  state.target = { type, value };
  const opt = $('#source option[value="target"]');
  opt.hidden = false;
  opt.textContent = type === 'word' ? `Only: “${value}”` : `Only: letter ${value.toUpperCase()}`;
  setSource('target');
}

function setSource(value) {
  state.source = value;
  startExercise();
  $('#source').value = value;
  showTab('practice');
  nextPrompt();
}

function renderPrompt() {
  const s = state.session;
  const frag = document.createDocumentFragment();
  [...s.text].forEach((ch, i) => {
    const span = document.createElement('span');
    span.textContent = i === 0 ? ch.toUpperCase() : ch;
    const err = s.slipsAt.has(i) ? ' err slip' : s.errorsAt.has(i) ? ' err' : '';
    if (i < s.pos) span.className = `done${err}`;
    else if (i === s.pos) span.className = `cur${err}`;
    if (ch === ' ') span.classList.add('sp');
    if (s.isRepeat(i)) span.classList.add('rep');
    frag.append(span);
  });
  $('#prompt').replaceChildren(frag);

  // Mirror iOS: shift is on at the start of a sentence, and the predictive bar
  // shows the word in progress, the word you're on, and the next one.
  kb.setShift(s.pos === 0);
  if (prefs.predictBar) kb.setSuggestions(suggestionsFor(s.text, s.pos));

  const st = s.stats();
  $('#wpm').textContent = Math.round(st.wpm);
  $('#acc').textContent = `${Math.round(st.accuracy)}%`;
  $('#misses').textContent = st.misses;
  $('#slips').textContent = st.slips;
  $('#done-banner').hidden = !s.done;
  if (prefs.keyboard === 'ios') {
    const shown = typedText(s.text, s.pos);
    if (nativeInput.value !== shown) nativeInput.value = shown;
  }
}

// ---------- iOS keyboard test ----------
// A real text box, typed with the phone's own keyboard. Every keystroke is
// read as it arrives: the right letter goes in, a wrong one is logged and
// thrown away (like the app keyboard, which stops you on a miss). Anything
// that isn't a single typed character (a prediction, an autocorrect swap,
// a paste) is undone, so the result measures your keystrokes.

const nativeInput = $('#native-input');
const NATIVE_LAYOUT = computeLayout(414, { bar: true }); // only used to tell neighbors from far-off keys
let noteTimer = 0;

function nativeNote(msg) {
  $('#native-note').textContent = msg;
  clearTimeout(noteTimer);
  if (msg) noteTimer = setTimeout(() => ($('#native-note').textContent = ''), 4000);
}

function handleNativeChar(raw) {
  const s = state.session;
  if (!s) return;
  if (s.done) {
    if (raw === ' ' || raw === '\n') nextPrompt();
    return;
  }
  const intended = s.expected;
  const ch = normalizeChar(raw);
  const slip = ch !== intended && isNativeSlip(NATIVE_LAYOUT, intended, ch);
  const result = s.input(ch, { slip });
  if (!result) return;
  if (result.firstTry || result.ok) {
    state.native.push(
      nativeTap({
        layout: NATIVE_LAYOUT,
        intendedChar: intended,
        gotChar: ch,
        firstTry: result.firstTry,
        t: Date.now(),
        s: state.sessionId,
        e: state.exercise.id,
        hand: prefs.hand,
        settings: { predictive: prefs.iosPredictive, autocorrect: prefs.iosAutocorrect },
      }),
    );
    state.native = saveNative(state.native);
  }
  if (!result.ok) {
    $('#prompt').classList.remove('shake');
    void $('#prompt').offsetWidth;
    $('#prompt').classList.add('shake');
  }
  renderPrompt();
}

nativeInput.addEventListener('beforeinput', (e) => {
  if (e.inputType === 'insertText' && e.data && [...e.data].length === 1) {
    e.preventDefault();
    handleNativeChar(e.data);
  } else if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') {
    e.preventDefault();
    if (state.session?.done) nextPrompt();
  }
});
// Whatever beforeinput didn't handle (it isn't always cancelable) lands here.
nativeInput.addEventListener('input', () => {
  const s = state.session;
  const shown = typedText(s.text, s.pos);
  const k = readKeystroke(shown, nativeInput.value);
  if (k.type === 'char') handleNativeChar(k.ch);
  else if (k.type === 'other') nativeNote('Predictions and autocorrect don’t count here: type each letter.');
  else if (k.type === 'delete') nativeNote('No need to delete: wrong letters don’t go in.');
  renderPrompt();
});
nativeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    if (state.session?.done) nextPrompt();
  }
});

function applyIosSettings() {
  $('#ios-predictive').value = prefs.iosPredictive ? '1' : '0';
  $('#ios-autocorrect').value = prefs.iosAutocorrect ? '1' : '0';
  nativeInput.setAttribute('autocorrect', prefs.iosAutocorrect ? 'on' : 'off');
  nativeInput.spellcheck = prefs.iosAutocorrect;
}
$('#ios-predictive').addEventListener('change', (e) => {
  prefs.iosPredictive = e.target.value === '1';
  savePrefs();
});
$('#ios-autocorrect').addEventListener('change', (e) => {
  prefs.iosAutocorrect = e.target.value === '1';
  savePrefs();
  applyIosSettings();
});

function setKeyboard(mode) {
  const changed = prefs.keyboard !== mode;
  prefs.keyboard = mode;
  savePrefs();
  document.body.dataset.keyboard = mode;
  for (const b of document.querySelectorAll('[data-kb-btn]')) b.setAttribute('aria-pressed', String(b.dataset.kbBtn === mode));
  if (changed) {
    startExercise();
    nextPrompt();
  }
  nativeNote('');
  // Bring up the iOS keyboard right away (this runs inside the tap, so iOS allows it).
  if (mode === 'ios') nativeInput.focus();
  else nativeInput.blur();
}
for (const b of document.querySelectorAll('[data-kb-btn]')) b.addEventListener('click', () => setKeyboard(b.dataset.kbBtn));
applyIosSettings();

// ---------- tap map ----------

// The letters to limit the map to, when showing a letter-drill exercise.
function exerciseLetters() {
  return state.range === 'exercise' && state.lastExercise?.letters ? new Set(state.lastExercise.letters) : null;
}

function filteredTaps() {
  if (state.range === 'exercise') {
    const ex = state.lastExercise;
    if (!ex) return [];
    const only = exerciseLetters();
    return state.taps.filter((t) => t.e === ex.id && !isSlipTap(t) && (!only || only.has(t.intended)));
  }
  const taps = handTaps();
  if (state.range === 'session') return taps.filter((t) => t.s === state.sessionId);
  if (state.range === 'last200') return taps.slice(-200);
  return taps;
}

function renderMap() {
  const taps = filteredTaps();
  drawTapMap($('#map'), taps, {
    bar: prefs.predictBar,
    width: Math.min(document.documentElement.clientWidth - 16, 430),
    focus: state.focus,
    only: exerciseLetters(),
    missesOnly: state.missesOnly,
    onKey: (id) => {
      state.focus = state.focus === id ? null : id;
      renderMap();
    },
  });

  const letterTaps = taps.filter((t) => t.intended.length === 1 || t.intended === 'space');
  const correct = letterTaps.filter((t) => t.intended === t.registered).length;
  const bias = overallBias(letterTaps);
  const conf = topConfusions(letterTaps, 5);

  const ex = state.lastExercise;
  const slipCount =
    state.range === 'exercise'
      ? state.taps.filter((t) => ex && t.e === ex.id && isSlipTap(t)).length
      : handTaps({ withSlips: true }).filter(isSlipTap).length;
  const handName = (h) => HAND_NAMES[h || 'both'];
  // iOS keyboard exercises have no positions, so the map can't show them.
  const lastIos = state.native.at(-1)?.t ?? 0;
  const iosNewer = state.range === 'exercise' && lastIos > (state.taps.at(-1)?.t ?? 0);
  const iosNote = iosNewer
    ? `<span class="na">Your last exercise was on the <b>iOS keyboard</b>, which has no tap map (a web page can’t see where you touch it). Its speed and accuracy are on the Progress tab.</span> `
    : '';
  $('#map-scope').innerHTML =
    iosNote +
    (state.range === 'exercise'
      ? ex
        ? `${iosNewer ? 'Showing your last exercise on this app’s keyboard' : 'Last exercise'}: <b>${ex.label}</b> with ${handName(ex.hand)}${
            ex.letters ? `, showing only ${ex.letters.map((l) => l.toUpperCase()).join(', ')}` : ''
          }.`
        : 'No exercise on this app’s keyboard logged yet.'
      : `Taps made with <b>${handName(prefs.hand)}</b>.`);
  $('#map-summary').innerHTML = letterTaps.length
    ? `
      <div class="tiles">
        <div class="tile"><b>${letterTaps.length}</b><span>taps</span></div>
        <div class="tile"><b>${Math.round(accuracy(correct, letterTaps.length))}%</b><span>hit intended key</span></div>
        <div class="tile"><b>${letterTaps.length - correct}</b><span>misses (${Math.round(100 - accuracy(correct, letterTaps.length))}%)</span></div>
        <div class="tile"><b>${describeOffset(bias.meanDx, bias.meanDy)}</b><span>average aim vs key center</span></div>
      </div>
      ${
        conf.length
          ? `<p class="conf">Most common aim misses: ${conf
              .map((c) => `<span class="pill">${label(c.intended)} → ${label(c.registered)} ×${c.count}</span>`)
              .join(' ')}</p>`
          : ''
      }${
        slipCount
          ? `<p class="fine">${slipCount} spelling slip${slipCount === 1 ? '' : 's'} (taps that landed well away from the key you needed) left out, since you meant to hit that key.</p>`
          : ''
      }`
    : '<p class="empty">No taps logged yet. Type a few prompts on the Practice tab, then come back.</p>';

  $('#focus-label').textContent = state.focus ? `Showing only “${label(state.focus)}”. Tap it again to show all keys.` : 'Tap a key to zoom in on it.';

  // Worst keys first: most misses, then most taps.
  const rows = summaryList(taps)
    .sort((a, b) => b.misses - a.misses || b.count - a.count)
    .filter((s) => !state.focus || s.key === state.focus)
    .map((s) => {
      const top = s.confusions[0];
      return `<tr class="${s.key === state.focus ? 'sel' : ''}" data-key="${s.key}">
        <td class="k">${label(s.key)}</td>
        <td>${s.count}</td>
        <td class="${s.missRate >= 0.15 ? 'bad' : ''}">${Math.round(s.missRate * 100)}% <span class="n">(${s.misses})</span></td>
        <td>${
          state.missesOnly
            ? s.misses
              ? describeOffset(s.missMeanDx, s.missMeanDy)
              : '–'
            : s.count >= 3
              ? describeOffset(s.meanDx, s.meanDy)
              : '–'
        }</td>
        <td>${top ? `${label(top[0])} ×${top[1]}` : '–'}</td>
      </tr>`;
    })
    .join('');
  $('#key-table tbody').innerHTML = rows;
  $('#aim-col').textContent = state.missesOnly ? 'Avg miss' : 'Avg aim';
}

const label = keyLabel;

// ---------- progress ----------

function pointLabel(p, by) {
  const d = new Date(p.start);
  return by === 'day'
    ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function trendTile(value, label, t, { unit = '', better = 'up', digits = 0 } = {}) {
  let delta = '';
  if (t && Math.abs(t.change) >= 10 ** -digits) {
    const good = better === 'up' ? t.change > 0 : t.change < 0;
    delta = `<em class="${good ? 'good' : 'bad'}">${t.change > 0 ? '▲' : '▼'} ${Math.abs(t.change).toFixed(digits)}${unit} since first</em>`;
  }
  return `<div class="tile"><b>${value}</b><span>${label}</span>${delta}</div>`;
}

function byHand(list, allHands) {
  return allHands ? list : list.filter((t) => (t.h || 'both') === prefs.hand);
}

const KB_NAMES = { app: 'This app’s keyboard', ios: 'iOS keyboard' };
const fmt = (v, d = 0) => (v == null || Number.isNaN(v) ? '–' : v.toFixed(d));

function accuracyAxis(values) {
  const vals = values.filter((v) => v != null);
  return { yMin: Math.max(0, Math.floor((Math.min(...vals, 100) - 5) / 10) * 10), yMax: 100 };
}

function renderProgress() {
  const view = $('#prog-kb').value;
  const by = $('#prog-by').value;
  const allHands = $('#prog-hand').value === 'all';
  $('#progress-view').dataset.view = view;
  const appTaps = byHand(state.taps, allHands);
  const iosTaps = byHand(state.native, allHands);
  const handText = allHands ? 'All hands combined' : `Typing with <b>${HAND_NAMES[prefs.hand]}</b>`;
  $('#prog-scope').innerHTML =
    view === 'compare' ? `${handText}: the app’s keyboard vs the iOS keyboard.` : `${handText}, ${KB_NAMES[view]}.`;

  if (view === 'compare') return renderCompare(appTaps, iosTaps, by);

  const series = progressSeries(view === 'ios' ? iosTaps : appTaps, { by });
  $('#prog-empty').hidden = series.length > 0;
  $('#prog-body').hidden = series.length === 0;
  $('#prog-empty').textContent =
    view === 'ios'
      ? 'No iOS keyboard results yet. On the Practice tab, switch Keyboard to “iOS keyboard” and type a few prompts.'
      : 'Not enough history yet. Each point needs at least 10 letters typed; keep practicing and check back.';
  if (!series.length) return;

  const last = series[series.length - 1];
  $('#prog-tiles').innerHTML = [
    trendTile(fmt(last.wpm), 'WPM, latest', trend(series, 'wpm')),
    trendTile(`${fmt(last.accuracy)}%`, 'accuracy, latest', trend(series, 'accuracy'), { unit: ' pts' }),
    view === 'ios'
      ? trendTile(fmt(last.aimPer100, 1), 'aim misses per 100', trend(series, 'aimPer100'), { better: 'down', digits: 1 })
      : trendTile(fmt(last.offset, 1), 'pt from center', trend(series, 'offset'), { better: 'down', digits: 1 }),
    view === 'ios'
      ? trendTile(fmt(last.slipsPer100, 1), 'spelling slips per 100', trend(series, 'slipsPer100'), { better: 'down', digits: 1 })
      : trendTile(String(last.weakLetters), 'weak letters now', trend(series, 'weakLetters'), { better: 'down' }),
  ].join('');

  const labels = series.map((p) => pointLabel(p, by));
  const cls = view === 'ios' ? 's-ios' : 's-main';
  const one = (field) => [{ name: '', cls, values: series.map((p) => p[field]) }];
  lineChart($('#chart-wpm'), { labels, series: one('wpm') });
  lineChart($('#chart-acc'), { labels, series: one('accuracy'), format: (v) => `${v.toFixed(0)}%`, ...accuracyAxis(series.map((p) => p.accuracy)) });
  $('#miss-legend').innerHTML = '<i class="sw s-aim"></i> aim misses &nbsp; <i class="sw s-slip"></i> spelling slips';
  lineChart($('#chart-miss'), {
    labels,
    series: [
      { name: 'aim', cls: 's-aim', values: series.map((p) => p.aimPer100) },
      { name: 'spelling', cls: 's-slip', values: series.map((p) => p.slipsPer100) },
    ],
    format: (v) => v.toFixed(1),
  });
  if (view === 'app') {
    lineChart($('#chart-offset'), { labels, series: one('offset'), format: (v) => v.toFixed(0) });
    const weakMax = Math.max(2, Math.ceil(Math.max(...series.map((p) => p.weakLetters)) / 2) * 2);
    lineChart($('#chart-weak'), { labels, series: one('weakLetters'), yMax: weakMax });
  }

  $('#progress-view .prog-table tbody').innerHTML = series
    .slice()
    .reverse()
    .map(
      (p) => `<tr><td>${pointLabel(p, by)}</td><td>${fmt(p.wpm)}</td><td>${fmt(p.accuracy)}%</td>
        <td>${p.aimMisses} / ${p.slips}</td><td>${fmt(p.offset, 1)}</td><td>${view === 'ios' ? '–' : p.weakLetters}</td></tr>`,
    )
    .join('');
}

function compareRow(name, taps, sub = false) {
  const st = bucketStats(taps);
  return `<tr><td class="${sub ? 'sub' : ''}">${name}</td><td>${st.letters}</td><td>${fmt(st.wpm)}</td>
    <td>${st.accuracy == null ? '–' : `${fmt(st.accuracy, 1)}%`}</td><td>${fmt(st.aimPer100, 1)}</td><td>${fmt(st.slipsPer100, 1)}</td></tr>`;
}

function worstLetters(taps) {
  const list = letterMissRates(taps).filter((l) => l.misses).slice(0, 5);
  return list.length ? list.map((l) => `<span class="pill">${l.letter.toUpperCase()} ${Math.round(l.rate * 100)}%</span>`).join(' ') : 'none yet';
}

function renderCompare(appTaps, iosTaps, by) {
  const a = progressSeries(appTaps, { by });
  const b = progressSeries(iosTaps, { by });
  const any = a.length || b.length;
  $('#prog-empty').hidden = !!any;
  $('#prog-body').hidden = !any;
  $('#prog-empty').textContent = 'Not enough history yet. Type at least 10 letters with each keyboard, then check back.';
  if (!any) return;

  // iOS results split by the settings they were typed with.
  const combos = new Map();
  for (const t of iosTaps) {
    const k = `${t.pr ?? 1}${t.ac ?? 1}`;
    if (!combos.has(k)) combos.set(k, []);
    combos.get(k).push(t);
  }
  const comboRows =
    combos.size > 1
      ? [...combos.entries()]
          .sort()
          .reverse()
          .map(([k, taps]) => compareRow(settingsLabel({ pr: k[0] === '1', ac: k[1] === '1' }), taps, true))
          .join('')
      : '';
  const onlyCombo = combos.size === 1 ? ` <span class="n">(${settingsLabel(iosTaps[0])})</span>` : '';
  $('#prog-compare').innerHTML = `
    <h3>All time <span>first try, per 100 letters</span></h3>
    <table>
      <thead><tr><th></th><th>Letters</th><th>WPM</th><th>Acc</th><th>Aim</th><th>Slips</th></tr></thead>
      <tbody>
        ${compareRow('<i class="sw s-main"></i>This app', appTaps)}
        ${compareRow(`<i class="sw s-ios"></i>iOS keyboard${onlyCombo}`, iosTaps)}
        ${comboRows}
      </tbody>
    </table>
    <p class="fine">Most missed letters (aim misses only). This app: ${worstLetters(appTaps)}<br />iOS keyboard: ${worstLetters(iosTaps)}</p>
    <p class="fine">On the iOS keyboard an <b>aim miss</b> is a letter right next to the one you needed. iOS quietly resizes
      key targets based on what it predicts you’ll type next; this app’s keyboard doesn’t. So if the iOS numbers are
      worse, its predictions are costing you; if they’re better, they’re helping.${
        !a.length || !b.length ? ' Type at least 10 letters with each keyboard to see both lines on the charts.' : ''
      }</p>`;

  const rows = alignSeries(a, b);
  const labels = rows.map((r) => pointLabel(r, by));
  const two = (field) => [
    { name: 'app', cls: 's-main', values: rows.map((r) => r.a?.[field] ?? null) },
    { name: 'iOS', cls: 's-ios', values: rows.map((r) => r.b?.[field] ?? null) },
  ];
  lineChart($('#chart-wpm'), { labels, series: two('wpm') });
  const acc = two('accuracy');
  lineChart($('#chart-acc'), { labels, series: acc, format: (v) => `${v.toFixed(0)}%`, ...accuracyAxis(acc.flatMap((x) => x.values)) });
  $('#miss-legend').innerHTML = '<i class="sw s-main"></i> this app &nbsp; <i class="sw s-ios"></i> iOS keyboard &nbsp; (aim misses only)';
  lineChart($('#chart-miss'), { labels, series: two('aimPer100'), format: (v) => v.toFixed(1) });
}

$('#prog-kb').addEventListener('change', renderProgress);
$('#prog-by').addEventListener('change', renderProgress);
$('#prog-hand').addEventListener('change', renderProgress);

// ---------- weak spots ----------

const countMisses = (h) => [...h].filter((c) => c === '1').length;

function historyDots(h) {
  return `<span class="hist">${[...h].map((c) => `<i class="${c === '1' ? 'm' : 'c'}"></i>`).join('')}</span>`;
}

function renderWeak() {
  const weakW = weakWords(handWords());
  const taps = handTaps();
  const allLetters = letterStats(taps);
  const weakL = weakLetters(taps);
  const weakSet = new Set(weakL.map((l) => l.letter));

  $('#weak-summary').innerHTML = `
    <div class="tiles">
      <div class="tile"><b>${weakL.length}</b><span>weak letters</span></div>
      <div class="tile"><b>${weakW.length}</b><span>weak words</span></div>
    </div>`;
  $('#practice-weak-words').disabled = !weakW.length;
  $('#practice-weak-letters').disabled = !weakL.length;

  $('#letters-table tbody').innerHTML = allLetters.length
    ? allLetters
        .filter((l) => l.history.length)
        .map(
          (l) => `<tr data-letter="${l.letter}" class="${weakSet.has(l.letter) ? 'weak' : ''}">
          <td class="k">${l.letter.toUpperCase()}</td>
          <td class="${weakSet.has(l.letter) ? 'bad' : ''}">${Math.round(l.rate * 100)}% <span class="n">(${countMisses(l.history)} of ${l.history.length})</span></td>
          <td>${l.misses} / ${l.tries}</td>
          <td class="go">Practice ›</td></tr>`,
        )
        .join('')
    : '<tr><td colspan="4" class="emptycell">Type a few prompts first.</td></tr>';

  $('#words-table tbody').innerHTML = weakW.length
    ? weakW
        .map(
          (w) => `<tr data-word="${w.word}">
          <td class="k">${w.word}</td>
          <td class="bad">${Math.round(w.rate * 100)}% <span class="n">(${countMisses(w.history)} of ${w.history.length})</span></td>
          <td>${historyDots(w.history)}</td>
          <td class="go">Practice ›</td></tr>`,
        )
        .join('')
    : '<tr><td colspan="4" class="emptycell">No weak words. Nice.</td></tr>';
}

// ---------- tabs & controls ----------

function showTab(name) {
  document.body.dataset.tab = name;
  for (const b of document.querySelectorAll('[data-tab-btn]')) b.setAttribute('aria-selected', String(b.dataset.tabBtn === name));
  for (const el of document.querySelectorAll('.hand-name')) el.textContent = HAND_NAMES[prefs.hand];
  if (name === 'map') renderMap();
  if (name === 'weak') renderWeak();
  if (name === 'progress') renderProgress();
}

for (const b of document.querySelectorAll('[data-tab-btn]')) b.addEventListener('click', () => showTab(b.dataset.tabBtn));

$('#show-taps').checked = prefs.showTaps;
$('#show-taps').addEventListener('change', (e) => {
  prefs.showTaps = kb.showTaps = e.target.checked;
  savePrefs();
});

$('#repeat').value = String(prefs.repeatMisses);
$('#repeat').addEventListener('change', (e) => {
  prefs.repeatMisses = Number(e.target.value);
  savePrefs();
  // Apply to the prompt in progress without losing your place.
  state.session.repeatMisses = prefs.repeatMisses;
});

$('#source').addEventListener('change', (e) => setSource(e.target.value));

function setHand(hand) {
  const changed = prefs.hand !== hand;
  prefs.hand = hand;
  savePrefs();
  if (changed) startExercise();
  for (const b of document.querySelectorAll('[data-hand]')) b.setAttribute('aria-pressed', String(b.dataset.hand === hand));
  showTab(document.body.dataset.tab);
  // Weak spots differ per hand, so pick fresh text unless you're mid-prompt.
  if (!state.session || state.session.pos === 0 || state.session.done) nextPrompt();
}
for (const b of document.querySelectorAll('[data-hand]')) b.addEventListener('click', () => setHand(b.dataset.hand));

$('#predict-bar').checked = prefs.predictBar;
$('#predict-bar').addEventListener('change', (e) => {
  prefs.predictBar = e.target.checked;
  savePrefs();
  lastW = 0;
  layoutAll();
  renderPrompt();
});

$('#practice-weak-words').addEventListener('click', () => setSource('weak-words'));
$('#practice-weak-letters').addEventListener('click', () => setSource('weak-letters'));
$('#letters-table tbody').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-letter]');
  if (tr) practiceTarget('letter', tr.dataset.letter);
});
$('#words-table tbody').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-word]');
  if (tr) practiceTarget('word', tr.dataset.word);
});
$('#skip').addEventListener('click', nextPrompt);
$('#next').addEventListener('click', nextPrompt);
function setRange(value) {
  state.range = value;
  prefs.mapRange = value;
  savePrefs();
  $('#range').value = value;
}
$('#to-map').addEventListener('click', () => {
  setRange('exercise');
  showTab('map');
});

$('#misses-only').addEventListener('change', (e) => {
  state.missesOnly = e.target.checked;
  renderMap();
});
$('#range').addEventListener('change', (e) => {
  setRange(e.target.value);
  renderMap();
});
$('#key-table tbody').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-key]');
  if (!tr) return;
  state.focus = state.focus === tr.dataset.key ? null : tr.dataset.key;
  renderMap();
  $('#map').scrollIntoView({ behavior: 'smooth', block: 'center' });
});
// ---------- backup ----------

function backupStatus(msg) {
  $('#backup-status').textContent = msg;
}

$('#export').addEventListener('click', async () => {
  const backup = makeBackup({ taps: state.taps, native: state.native, words: state.words, lastExercise: state.lastExercise, prefs, build: BUILD });
  const name = backupFilename();
  const text = JSON.stringify(backup);
  const file = new File([text], name, { type: 'application/json' });
  // On iPhone this opens the share sheet: "Save to Files", AirDrop, Mail...
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Tap Trainer backup' });
      backupStatus(`Backed up ${state.taps.length} taps.`);
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return backupStatus('Backup cancelled.');
      /* fall through to a download */
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  backupStatus(`Downloaded ${name} (${state.taps.length} taps).`);
});

$('#import').addEventListener('click', () => $('#import-file').click());
$('#import-file').addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  try {
    const data = parseBackup(JSON.parse(await f.text()));
    const merged = mergeTaps(state.taps, data.taps);
    state.taps = saveTaps(merged.taps);
    const mergedNative = mergeTaps(state.native, data.native);
    state.native = saveNative(mergedNative.taps);
    state.words = mergeWords(state.words, data.words);
    saveWordStats(state.words);
    if (!state.lastExercise && data.lastExercise) {
      state.lastExercise = data.lastExercise;
      saveLastExercise(state.lastExercise);
    }
    backupStatus(
      merged.added || mergedNative.added
        ? `Restored ${merged.added} tap${merged.added === 1 ? '' : 's'}${
            mergedNative.added ? `, ${mergedNative.added} iOS keyboard keystroke${mergedNative.added === 1 ? '' : 's'}` : ''
          } and word history from ${f.name}. Anything already here was kept.`
        : `Nothing new in ${f.name}: everything in it is already here.`,
    );
    renderMap();
  } catch (err) {
    backupStatus(err instanceof SyntaxError ? 'That file isn’t valid JSON.' : err.message);
  }
});
$('#clear').addEventListener('click', () => {
  const btn = $('#clear');
  if (btn.dataset.armed) {
    clearTaps();
    clearWordStats();
    clearNative();
    state.native = [];
    state.taps = [];
    state.words = {};
    delete btn.dataset.armed;
    btn.textContent = 'Clear data';
    renderMap();
  } else {
    btn.dataset.armed = '1';
    btn.textContent = 'Tap again to clear';
    setTimeout(() => {
      delete btn.dataset.armed;
      btn.textContent = 'Clear data';
    }, 3000);
  }
});

let lastW = 0;
function layoutAll() {
  const w = kbWidth();
  if (w !== lastW) {
    lastW = w;
    kb.render(w, { bar: prefs.predictBar });
  }
  if (document.body.dataset.tab === 'map') renderMap();
}
window.addEventListener('resize', layoutAll);

// Stop iOS double-tap zoom and rubber-band scrolling on the practice screen.
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

layoutAll();
if (prefs.keyboard !== 'ios') prefs.keyboard = 'app';
// A reload (like "Tap to update") can bring back the menus' old values on
// screen while the app starts fresh, so the map said "Last exercise" but
// showed everything. Set every control from the app's own state instead.
state.range = ['all', 'exercise', 'last200', 'session'].includes(prefs.mapRange) ? prefs.mapRange : 'all';
$('#range').value = state.range;
$('#misses-only').checked = state.missesOnly;
$('#source').value = state.source;
document.body.dataset.keyboard = prefs.keyboard;
for (const b of document.querySelectorAll('[data-kb-btn]')) b.setAttribute('aria-pressed', String(b.dataset.kbBtn === prefs.keyboard));
showTab('practice');
setHand(['left', 'right', 'both'].includes(prefs.hand) ? prefs.hand : 'both');
if (!state.session) nextPrompt();

// ---------- updates ----------
// A Home Screen app on iOS is usually resumed rather than reloaded, so it can
// keep running an old build for days. Check version.json (never cached) on
// launch, whenever the app comes back to the foreground, and every few
// minutes, and offer a reload when a newer build is deployed. Reloading keeps
// all your data: it lives in localStorage, which updates don't touch.

for (const el of document.querySelectorAll('.build-info')) el.textContent = describeBuild();

let swReg = null;
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .then((r) => (swReg = r))
    .catch(() => {});
}

async function checkForUpdate() {
  if (BUILD.sha === 'dev') return;
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const remote = await res.json();
    if (isNewer(remote)) {
      $('#update-banner').hidden = false;
      $('#update-what').textContent = describeBuild(remote);
    }
  } catch {
    /* offline */
  }
  swReg?.update().catch(() => {});
}

$('#update-banner').addEventListener('click', () => {
  $('#update-banner').textContent = 'Updating…';
  location.reload();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkForUpdate();
});
window.addEventListener('pageshow', checkForUpdate);
setInterval(checkForUpdate, 5 * 60 * 1000);
checkForUpdate();

// Ask iOS to treat our storage as persistent so it isn't evicted.
navigator.storage?.persist?.().catch(() => {});

// Exposed for debugging in the console.
window.__trainer = { state, keyById, WORD_WINDOW };
