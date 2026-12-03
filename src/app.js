import { Keyboard } from './keyboard.js';
import { keyById, center } from './layout.js';
import { Session } from './session.js';
import { randomPrompt, DRILLS } from './prompts.js';
import { loadTaps, saveTaps, clearTaps } from './storage.js';
import { summaryList, overallBias, describeOffset, topConfusions, accuracy } from './stats.js';
import { drawTapMap, keyLabel } from './tapmap.js';

const $ = (sel) => document.querySelector(sel);

const state = {
  taps: loadTaps(),
  session: null,
  sessionId: Date.now(),
  source: 'sentences',
  focus: null,
  missesOnly: false,
  range: 'all',
};

let prefs = { showTaps: true, repeatMisses: 0 };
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

// ---------- keyboard ----------

const kb = new Keyboard($('#keyboard'), handleTap);
kb.showTaps = prefs.showTaps;

function kbWidth() {
  return Math.min(document.documentElement.clientWidth, 430);
}

function handleTap({ key, x, y, downX, downY, layout }) {
  const s = state.session;
  if (!s) return;

  if (s.done) {
    if (key.id === 'return' || key.id === 'space') nextPrompt();
    return;
  }

  const intendedChar = s.expected;
  const intendedKey = layout.keys.find((k) => k.char === intendedChar);
  const registered = key.char ?? null;
  const result = s.input(registered);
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
  });
  state.taps = saveTaps(state.taps);

  kb.flashTap({ x, y, downX, downY, ok: result.ok, intendedKey });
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

function pickText() {
  if (state.source === 'sentences') return randomPrompt(state.session?.text);
  return DRILLS[state.source];
}

function nextPrompt() {
  state.session = new Session(pickText(), { repeatMisses: prefs.repeatMisses });
  renderPrompt();
}

function renderPrompt() {
  const s = state.session;
  const frag = document.createDocumentFragment();
  [...s.text].forEach((ch, i) => {
    const span = document.createElement('span');
    span.textContent = i === 0 ? ch.toUpperCase() : ch;
    if (i < s.pos) span.className = s.errorsAt.has(i) ? 'done err' : 'done';
    else if (i === s.pos) span.className = s.errorsAt.has(i) ? 'cur err' : 'cur';
    if (ch === ' ') span.classList.add('sp');
    if (s.isRepeat(i)) span.classList.add('rep');
    frag.append(span);
  });
  $('#prompt').replaceChildren(frag);

  // Mirror iOS: shift is on at the start of a sentence, and the predictive bar
  // shows the word in progress, the word you're on, and the next one.
  kb.setShift(s.pos === 0);
  kb.setSuggestions(suggestionsFor(s.text, s.pos));

  const st = s.stats();
  $('#wpm').textContent = Math.round(st.wpm);
  $('#acc').textContent = `${Math.round(st.accuracy)}%`;
  $('#misses').textContent = st.misses;
  $('#done-banner').hidden = !s.done;
}

// ---------- tap map ----------

function filteredTaps() {
  if (state.range === 'session') return state.taps.filter((t) => t.s === state.sessionId);
  if (state.range === 'last200') return state.taps.slice(-200);
  return state.taps;
}

function renderMap() {
  const taps = filteredTaps();
  drawTapMap($('#map'), taps, {
    width: Math.min(document.documentElement.clientWidth - 16, 430),
    focus: state.focus,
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

  $('#map-summary').innerHTML = letterTaps.length
    ? `
      <div class="tiles">
        <div class="tile"><b>${letterTaps.length}</b><span>taps</span></div>
        <div class="tile"><b>${Math.round(accuracy(correct, letterTaps.length))}%</b><span>hit intended key</span></div>
        <div class="tile"><b>${describeOffset(bias.meanDx, bias.meanDy)}</b><span>average aim vs key centre</span></div>
      </div>
      ${
        conf.length
          ? `<p class="conf">Most common slips: ${conf
              .map((c) => `<span class="pill">${label(c.intended)} → ${label(c.registered)} ×${c.count}</span>`)
              .join(' ')}</p>`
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
        <td class="${s.missRate >= 0.15 ? 'bad' : ''}">${Math.round(s.missRate * 100)}%</td>
        <td>${s.count >= 3 ? describeOffset(s.meanDx, s.meanDy) : '–'}</td>
        <td>${top ? `${label(top[0])} ×${top[1]}` : '–'}</td>
      </tr>`;
    })
    .join('');
  $('#key-table tbody').innerHTML = rows;
}

const label = keyLabel;

// ---------- tabs & controls ----------

function showTab(name) {
  document.body.dataset.tab = name;
  for (const b of document.querySelectorAll('[data-tab-btn]')) b.setAttribute('aria-selected', String(b.dataset.tabBtn === name));
  if (name === 'map') renderMap();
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

$('#source').addEventListener('change', (e) => {
  state.source = e.target.value;
  nextPrompt();
});
$('#skip').addEventListener('click', nextPrompt);
$('#next').addEventListener('click', nextPrompt);
$('#to-map').addEventListener('click', () => showTab('map'));

$('#misses-only').addEventListener('change', (e) => {
  state.missesOnly = e.target.checked;
  renderMap();
});
$('#range').addEventListener('change', (e) => {
  state.range = e.target.value;
  renderMap();
});
$('#key-table tbody').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-key]');
  if (!tr) return;
  state.focus = state.focus === tr.dataset.key ? null : tr.dataset.key;
  renderMap();
  $('#map').scrollIntoView({ behavior: 'smooth', block: 'center' });
});
$('#export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state.taps, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `taps-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#clear').addEventListener('click', () => {
  const btn = $('#clear');
  if (btn.dataset.armed) {
    clearTaps();
    state.taps = [];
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
    kb.render(w);
  }
  if (document.body.dataset.tab === 'map') renderMap();
}
window.addEventListener('resize', layoutAll);

// Stop iOS double-tap zoom and rubber-band scrolling on the practice screen.
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

layoutAll();
nextPrompt();
showTab('practice');

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// Exposed for debugging in the console.
window.__trainer = { state, keyById };
