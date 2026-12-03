// Drives the real page in an emulated iPhone with touch input.
// Skipped automatically when Playwright isn't installed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let playwright = null;
try {
  playwright = require('playwright');
} catch {
  /* not installed */
}

const ROOT = new URL('..', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

let server, browser, base;

before(async () => {
  if (!playwright) return;
  server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    try {
      const body = await readFile(join(ROOT, path === '/' ? 'index.html' : path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'text/html' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await playwright.chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.close();
});

async function phonePage() {
  const ctx = await browser.newContext({ ...playwright.devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.goto(base);
  await page.waitForSelector('.key');
  return { page, errors };
}

// Tap just past the edge of a key, toward the middle of the keyboard: an aim miss onto its neighbor.
async function nearMiss(page, id) {
  const c = await keyCenter(page, id);
  const side = c.x < 207 ? 1 : -1;
  await page.touchscreen.tap(c.x + side * (c.w * 0.75 + 3), c.y);
}

async function keyCenter(page, id) {
  return page.$eval(`.key[data-id="${id}"]`, (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width };
  });
}

test('typing the prompt with touch taps advances and logs every tap', { skip: !playwright }, async () => {
  const { page, errors } = await phonePage();
  const text = await page.evaluate(() => window.__trainer.state.session.text);

  // First tap: aim at the right key but land well off to one side (towards the
  // middle of the keyboard, so it stays on screen) -> a neighbor registers.
  const first = text[0] === ' ' ? 'space' : text[0];
  const c = await keyCenter(page, first);
  const side = c.x < 207 ? 1 : -1;
  await page.touchscreen.tap(c.x + side * (c.w * 0.75 + 3), c.y);
  let st = await page.evaluate(() => ({ pos: window.__trainer.state.session.pos, taps: window.__trainer.state.taps }));
  assert.equal(st.pos, 0, 'miss should not advance');
  assert.equal(st.taps.length, 1);
  assert.equal(st.taps[0].intended, first);
  assert.notEqual(st.taps[0].registered, first);
  assert.ok(Math.abs(st.taps[0].dx) > c.w * 0.5, `dx ${st.taps[0].dx}`);
  assert.equal(await page.locator('#misses').textContent(), '1');

  // Taps while stuck don't add more misses or get logged; then type the whole prompt.
  const next = await keyCenter(page, text[1] === ' ' ? 'space' : text[1]);
  await page.touchscreen.tap(next.x, next.y);
  assert.equal(await page.locator('#misses').textContent(), '1');
  assert.equal(await page.evaluate(() => window.__trainer.state.taps.length), 1);

  for (const ch of text) {
    const k = await keyCenter(page, ch === ' ' ? 'space' : ch);
    await page.touchscreen.tap(k.x, k.y);
  }
  st = await page.evaluate(() => ({ done: window.__trainer.state.session.done, n: window.__trainer.state.taps.length }));
  assert.ok(st.done);
  assert.equal(st.n, text.length + 1);
  assert.ok(await page.locator('#done-banner').isVisible());

  // Taps persist across reloads.
  await page.reload();
  await page.waitForSelector('.key');
  assert.equal(await page.evaluate(() => window.__trainer.state.taps.length), text.length + 1);

  // Tap map shows dots and a row per key.
  await page.click('[data-tab-btn="map"]');
  assert.equal(await page.locator('#map circle.tap.miss').count(), 1);
  assert.ok((await page.locator('#map circle.tap.hit').count()) >= text.length);
  assert.ok((await page.locator('#key-table tbody tr').count()) > 3);
  assert.match(await page.locator('#map-summary').textContent(), /taps/);

  // Focusing a key filters the dots.
  await page.click(`#key-table tbody tr[data-key="${first}"]`);
  const focused = await page.locator('#map circle.tap').count();
  assert.ok(focused >= 2 && focused < text.length);

  assert.deepEqual(errors, []);
  await page.context().close();
});

test('rollover: a second finger landing commits the first key', { skip: !playwright }, async () => {
  const { page } = await phonePage();
  const text = await page.evaluate(() => window.__trainer.state.session.text);
  const a = await keyCenter(page, text[0] === ' ' ? 'space' : text[0]);
  const b = await keyCenter(page, text[1] === ' ' ? 'space' : text[1]);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  await touch('touchStart', [{ x: a.x, y: a.y, id: 1 }]);
  await touch('touchStart', [{ x: a.x, y: a.y, id: 1 }, { x: b.x, y: b.y, id: 2 }]);
  assert.equal(await page.evaluate(() => window.__trainer.state.session.pos), 1);
  await touch('touchEnd', [{ x: b.x, y: b.y, id: 2 }]);
  await touch('touchEnd', []);
  assert.equal(await page.evaluate(() => window.__trainer.state.session.pos), 2);
  await page.context().close();
});

test('retype mode adds missed words back into the prompt', { skip: !playwright }, async () => {
  const { page, errors } = await phonePage();
  await page.selectOption('#repeat', '2');
  await page.click('#skip'); // fresh prompt with the setting applied
  const text = await page.evaluate(() => window.__trainer.state.session.text);
  const firstWord = text.split(' ')[0];
  const id = (ch) => (ch === ' ' ? 'space' : ch);
  // Miss once onto a neighbor of the first letter, then type the first word correctly.
  await nearMiss(page, firstWord[0]);
  for (const ch of firstWord) {
    const k = await keyCenter(page, id(ch));
    await page.touchscreen.tap(k.x, k.y);
  }
  const now = await page.evaluate(() => window.__trainer.state.session.text);
  assert.equal(now, [firstWord, firstWord, firstWord, ...text.split(' ').slice(1)].join(' '));
  assert.ok((await page.locator('#prompt span.rep').count()) === firstWord.length * 2);
  // Setting persists across reloads.
  await page.reload();
  await page.waitForSelector('.key');
  assert.equal(await page.inputValue('#repeat'), '2');
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('weak spots, hand modes and the prediction bar toggle', { skip: !playwright }, async () => {
  const { page, errors } = await phonePage();
  const id = (ch) => (ch === ' ' ? 'space' : ch);
  const tapKey = async (k) => {
    const c = await keyCenter(page, k);
    await page.touchscreen.tap(c.x, c.y);
  };

  // Left thumb: miss the first letter of the first word, then finish the word.
  await page.click('[data-hand="left"]');
  const text = await page.evaluate(() => window.__trainer.state.session.text);
  const word = text.split(' ')[0];
  await nearMiss(page, word[0]);
  for (const ch of word) await tapKey(id(ch));
  await tapKey('space');
  const st = await page.evaluate(() => window.__trainer.state);
  assert.ok(st.taps.every((t) => t.h === 'left'));
  assert.equal(st.words.left[word].m, 1);

  // Weak spots page lists it for the left thumb only.
  await page.click('[data-tab-btn="weak"]');
  assert.equal(await page.locator(`#words-table tr[data-word="${word}"]`).count(), 1);
  assert.match(await page.locator('#weak-view .hand-name').textContent(), /left/);
  await page.click('[data-hand="right"]');
  assert.equal(await page.locator(`#words-table tr[data-word="${word}"]`).count(), 0);
  await page.click('[data-hand="left"]');

  // Tapping it starts practice of just that word.
  await page.click(`#words-table tr[data-word="${word}"]`);
  assert.equal(await page.evaluate(() => document.body.dataset.tab), 'practice');
  const drill = await page.evaluate(() => window.__trainer.state.session.text);
  assert.ok(drill.split(' ').every((w) => w === word));
  assert.equal(await page.inputValue('#source'), 'target');

  // Prediction bar off: no bar key, keyboard is shorter; setting persists.
  const before = await page.$eval('#keyboard', (el) => el.offsetHeight);
  await page.uncheck('#predict-bar');
  assert.equal(await page.locator('.key[data-id="suggest"]').count(), 0);
  assert.ok((await page.$eval('#keyboard', (el) => el.offsetHeight)) < before);
  await page.reload();
  await page.waitForSelector('.key');
  assert.equal(await page.locator('.key[data-id="suggest"]').count(), 0);
  assert.deepEqual(errors, []);
  assert.equal(await page.getAttribute('[data-hand="left"]', 'aria-pressed'), 'true');

  assert.deepEqual(errors, []);
  await page.context().close();
});

test('a far-off wrong key is a spelling slip: word missed, aim stats untouched', { skip: !playwright }, async () => {
  const { page, errors } = await phonePage();
  await page.selectOption('#repeat', '1');
  await page.click('#skip');
  const text = await page.evaluate(() => window.__trainer.state.session.text);
  const word = text.split(' ')[0];
  const id = (ch) => (ch === ' ' ? 'space' : ch);
  const tapKey = async (k) => {
    const c = await keyCenter(page, k);
    await page.touchscreen.tap(c.x, c.y);
  };
  // Hit the space bar instead of the first letter: far away, so a slip.
  await tapKey('space');
  assert.equal(await page.locator('#slips').textContent(), '1');
  assert.equal(await page.locator('#misses').textContent(), '0');
  for (const ch of word) await tapKey(id(ch));
  const st = await page.evaluate(() => window.__trainer.state);
  assert.equal(st.session.text.split(' ')[1], word, 'word queued for retyping');
  assert.equal(st.taps[0].slip, 1);
  assert.equal(st.words.both[word].m, 1);
  await page.click('[data-tab-btn="map"]');
  assert.equal(await page.locator('#map circle.tap.miss').count(), 0);
  assert.match(await page.locator('#map-summary').textContent(), /1 spelling slip/);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('tap map "Last exercise" shows only that exercise, limited to the drilled letter', { skip: !playwright }, async () => {
  const { page, errors } = await phonePage();
  const id = (ch) => (ch === ' ' ? 'space' : ch);
  const tapKey = async (k) => {
    const c = await keyCenter(page, k);
    await page.touchscreen.tap(c.x, c.y);
  };
  const typeAhead = async (n) => {
    for (let i = 0; i < n; i++) {
      const ch = await page.evaluate(() => window.__trainer.state.session.expected);
      await tapKey(id(ch));
    }
  };
  // Some sentence typing first (a different exercise).
  await typeAhead(6);
  const first = await page.evaluate(() => window.__trainer.state.taps[0].intended);

  // Drill one letter from the Weak spots list.
  await page.click('[data-tab-btn="weak"]');
  await page.click(`#letters-table tr[data-letter="${first}"]`);
  await typeAhead(10);
  const st = await page.evaluate(() => window.__trainer.state);
  const exTaps = st.taps.filter((t) => t.e === st.lastExercise.id);
  assert.equal(exTaps.length, 10);
  assert.deepEqual(st.lastExercise.letters, [first]);
  const expectDots = exTaps.filter((t) => t.intended === first).length;

  await page.click('[data-tab-btn="map"]');
  await page.selectOption('#range', 'exercise');
  assert.equal(await page.locator('#map circle.tap').count(), expectDots);
  assert.match(await page.locator('#map-scope').textContent(), new RegExp(`showing only ${first.toUpperCase()}`));
  assert.equal(await page.locator('#map .map-key:not(.dim)').count(), 1);

  // Survives a reload.
  await page.reload();
  await page.waitForSelector('.key');
  await page.click('[data-tab-btn="map"]');
  await page.selectOption('#range', 'exercise');
  assert.equal(await page.locator('#map circle.tap').count(), expectDots);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('pressing shift (or another non-letter key) on purpose is not a miss', { skip: !playwright }, async () => {
  const { page, errors } = await phonePage();
  const text = await page.evaluate(() => window.__trainer.state.session.text);
  for (const k of ['shift', 'return', 'numbers']) {
    const c = await keyCenter(page, k);
    await page.touchscreen.tap(c.x, c.y);
  }
  const st = await page.evaluate(() => ({ pos: window.__trainer.state.session.pos, taps: window.__trainer.state.taps.length, s: window.__trainer.state.session.stats() }));
  if (!'azq'.includes(text[0])) {
    assert.equal(st.taps, 0);
    assert.equal(st.s.misses + st.s.slips, 0);
  }
  assert.equal(st.pos, 0);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('tap map draws a misses-only average when Misses only is on', { skip: !playwright }, async () => {
  const { page, errors } = await phonePage();
  const text = await page.evaluate(() => window.__trainer.state.session.text);
  const id = (ch) => (ch === ' ' ? 'space' : ch);
  await nearMiss(page, id(text[0]));
  for (const ch of text.slice(0, 8)) {
    const c = await keyCenter(page, id(ch));
    await page.touchscreen.tap(c.x, c.y);
  }
  await page.click('[data-tab-btn="map"]');
  assert.equal(await page.locator('#map .miss-mean').count(), 0);
  await page.check('#misses-only');
  assert.equal(await page.locator('#map .miss-mean').count(), 1);
  assert.equal(await page.locator('#aim-col').textContent(), 'Avg miss');
  assert.match(await page.locator('#key-table tbody').textContent(), /%\s*\(1\)/);
  assert.match(await page.locator('#map-summary').textContent(), /1\s*misses \(/);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('shows the build and offers an update when a newer build is deployed', { skip: !playwright }, async () => {
  const ctx = await browser.newContext({ ...playwright.devices['iPhone 11'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  let remote = { sha: 'aaa1111', run: 5, date: '2026-12-03T05:00:00Z' };
  await page.route('**/src/build.js', async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace("sha: 'dev', run: 0, date: ''", "sha: 'aaa1111', run: 5, date: '2026-12-03T05:00:00Z'");
    await route.fulfill({ response: res, body });
  });
  await page.route('**/version.json*', (route) => route.fulfill({ json: remote }));
  await page.goto(base);
  await page.waitForSelector('.key');
  assert.match(await page.locator('#practice .build-info').textContent(), /^Build 5 · aaa1111/);
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#update-banner').isVisible(), false, 'same build: no banner');

  // Log a tap, then a new build appears; coming back to the app shows the banner.
  const c = await keyCenter(page, 'q');
  await page.touchscreen.tap(c.x, c.y);
  remote = { sha: 'bbb2222', run: 6, date: '2026-12-03T06:00:00Z' };
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.locator('#update-banner').waitFor({ state: 'visible' });
  assert.match(await page.locator('#update-what').textContent(), /Build 6 · bbb2222/);
  await Promise.all([page.waitForEvent('load'), page.click('#update-banner')]);
  await page.waitForSelector('.key');
  assert.equal(await page.evaluate(() => window.__trainer.state.taps.length), 1, 'data survives the update');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('back up to a file and restore it into an empty app', { skip: !playwright }, async () => {
  const ctx = await browser.newContext({ ...playwright.devices['iPhone 11'], acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.goto(base);
  await page.waitForSelector('.key');
  for (let i = 0; i < 5; i++) {
    const ch = await page.evaluate(() => window.__trainer.state.session.expected);
    const c = await keyCenter(page, ch === ' ' ? 'space' : ch);
    await page.touchscreen.tap(c.x, c.y);
  }
  await page.click('[data-tab-btn="map"]');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  assert.match(download.suggestedFilename(), /^tap-trainer-backup-\d{4}-\d\d-\d\d\.json$/);
  const path = await download.path();

  // Wipe, then restore from the file.
  await page.click('#clear');
  await page.click('#clear');
  assert.equal(await page.evaluate(() => window.__trainer.state.taps.length), 0);
  await page.setInputFiles('#import-file', path);
  await page.locator('#backup-status', { hasText: 'Restored 5 taps' }).waitFor();
  assert.equal(await page.evaluate(() => window.__trainer.state.taps.length), 5);
  // Restoring again adds nothing.
  await page.setInputFiles('#import-file', path);
  await page.locator('#backup-status', { hasText: 'Nothing new' }).waitFor();
  await page.reload();
  await page.waitForSelector('.key');
  assert.equal(await page.evaluate(() => window.__trainer.state.taps.length), 5);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Progress tab charts existing history and filters by hand', { skip: !playwright }, async () => {
  const ctx = await browser.newContext({ ...playwright.devices['iPhone 11'] });
  // Three days of synthetic history: left thumb on days 1-2, both on day 3.
  await ctx.addInitScript(() => {
    if (localStorage.getItem('seeded')) return;
    const taps = [];
    const letters = 'asdfghjkl';
    for (let d = 0; d < 3; d++) {
      const start = new Date(2026, 10, 20 + d, 9).getTime();
      for (let i = 0; i < 40; i++) {
        const ch = letters[i % letters.length];
        const miss = i % (8 + d * 4) === 0;
        taps.push({ t: start + i * 250, s: d + 1, e: d + 1, f: 1, h: d < 2 ? 'left' : 'both', intended: ch, registered: miss ? 'q' : ch, dx: 6 - d * 2, dy: 4, keyW: 34.7, keyH: 45 });
      }
    }
    localStorage.setItem('typing-trainer.taps.v1', JSON.stringify(taps));
    localStorage.setItem('typing-trainer.prefs', JSON.stringify({ hand: 'left' }));
    localStorage.setItem('seeded', '1');
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.goto(base);
  await page.waitForSelector('.key');
  await page.click('[data-tab-btn="progress"]');
  assert.equal(await page.locator('#progress-view svg.chart').count(), 5);
  assert.equal(await page.locator('#chart-wpm circle.pt').count(), 2, 'left thumb: two days');
  assert.equal(await page.locator('#chart-miss .endlab').count(), 2, 'two series are labeled');
  await page.selectOption('#prog-hand', 'all');
  assert.equal(await page.locator('#chart-wpm circle.pt').count(), 3);
  assert.equal(await page.locator('.prog-table tbody tr').count(), 3);
  await page.selectOption('#prog-by', 'session');
  assert.equal(await page.locator('#chart-wpm circle.pt').count(), 3);
  // Tap a chart for a readout.
  const box = await page.locator('#chart-acc svg').boundingBox();
  await page.mouse.move(box.x + box.width - 20, box.y + 40);
  assert.match(await page.locator('#chart-acc .chart-tip').textContent(), /%/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('iOS keyboard test: types in a real text box, logs keystrokes apart, and compares on Progress', { skip: !playwright }, async () => {
  const { page, errors } = await phonePage();
  await page.selectOption('#source', 'home row');
  await page.click('[data-kb-btn="ios"]');
  assert.equal(await page.locator('.kb-dock').isVisible(), false, 'app keyboard hidden');
  assert.equal(await page.locator('#native-input').isVisible(), true);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'native-input');
  await page.selectOption('#ios-autocorrect', '0');
  assert.equal(await page.getAttribute('#native-input', 'autocorrect'), 'off');

  const text = await page.evaluate(() => window.__trainer.state.session.text);
  // First letter wrong (a neighbor), then everything right.
  const wrong = { a: 's', s: 'a', d: 'f', f: 'd', g: 'h', h: 'g', j: 'k', k: 'j', l: 'k', ' ': 'b' }[text[0]];
  await page.keyboard.type(wrong);
  assert.equal(await page.inputValue('#native-input'), '', 'a wrong letter does not go in');
  await page.keyboard.type(text);
  assert.equal(await page.locator('#done-banner').isVisible(), true);
  assert.equal(await page.inputValue('#native-input'), text[0].toUpperCase() + text.slice(1));

  const st = await page.evaluate(() => ({
    native: window.__trainer.state.native,
    taps: window.__trainer.state.taps.length,
    stored: JSON.parse(localStorage.getItem('typing-trainer.native.v1')).length,
  }));
  assert.equal(st.taps, 0, 'nothing added to the app keyboard tap log');
  assert.equal(st.native.length, text.length + 1);
  assert.equal(st.stored, st.native.length);
  assert.equal(st.native[0].registered, wrong === ' ' ? 'space' : wrong);
  assert.equal(st.native[0].slip, 0);
  assert.equal(st.native[0].ac, 0);
  assert.equal(st.native[0].kb, 'ios');
  assert.equal(await page.textContent('#misses'), '1');

  // A pasted word (like a prediction or autocorrect) is undone and not counted.
  await page.keyboard.press('Enter');
  const before = await page.evaluate(() => window.__trainer.state.native.length);
  await page.locator('#native-input').fill('hello');
  assert.equal(await page.inputValue('#native-input'), '');
  assert.equal(await page.evaluate(() => window.__trainer.state.native.length), before);
  assert.match(await page.textContent('#native-note'), /type each letter/);

  await page.click('[data-tab-btn="progress"]');
  await page.selectOption('#prog-kb', 'ios');
  assert.equal(await page.locator('#chart-acc circle.pt').count(), 1);
  assert.equal(await page.locator('#chart-offset').isVisible(), false, 'no aim chart without positions');
  await page.selectOption('#prog-kb', 'compare');
  assert.match(await page.textContent('#prog-compare'), /iOS keyboard/);
  assert.match(await page.textContent('#prog-compare'), /Predictive on, autocorrect off/);
  assert.equal(await page.locator('#chart-acc .s-ios.pt').count(), 1);

  // Switching back brings the app keyboard back.
  await page.click('[data-tab-btn="practice"]');
  await page.click('[data-kb-btn="app"]');
  assert.equal(await page.locator('.kb-dock').isVisible(), true);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('Last exercise on the tap map: follows the app keyboard after an iOS keyboard exercise, and survives a reload', { skip: !playwright }, async () => {
  const { page, errors } = await phonePage();
  const tapExpected = async (n) => {
    for (let i = 0; i < n; i++) {
      const id = await page.evaluate(() => {
        const ch = window.__trainer.state.session.expected;
        return ch === ' ' ? 'space' : ch;
      });
      const c = await keyCenter(page, id);
      await page.touchscreen.tap(c.x, c.y);
    }
  };
  await tapExpected(3);
  await page.click('[data-kb-btn="ios"]');
  await page.keyboard.type('x');
  await page.click('[data-tab-btn="map"]');
  await page.selectOption('#range', 'exercise');
  assert.match(await page.textContent('#map-scope'), /last exercise was on the iOS keyboard/);
  assert.match(await page.textContent('#map-scope'), /Showing your last exercise on this app’s keyboard/);

  // Back to the app keyboard: a new exercise, and the map follows it.
  await page.click('[data-tab-btn="practice"]');
  await page.click('[data-kb-btn="app"]');
  await tapExpected(2);
  const ex = await page.evaluate(() => window.__trainer.state.exercise.id);
  await page.click('[data-tab-btn="map"]');
  assert.doesNotMatch(await page.textContent('#map-scope'), /iOS keyboard/);
  assert.equal(await page.evaluate(() => window.__trainer.state.lastExercise.id), ex);
  assert.equal(await page.locator('#key-table tbody tr').count() > 0, true);

  // After a reload (like "Tap to update") the menu and the map still agree.
  await page.reload();
  await page.waitForSelector('.key');
  await page.click('[data-tab-btn="map"]');
  assert.equal(await page.inputValue('#range'), 'exercise');
  assert.match(await page.textContent('#map-scope'), /Last exercise/);
  assert.deepEqual(errors, []);
  await page.context().close();
});
