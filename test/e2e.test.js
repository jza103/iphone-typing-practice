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
  // middle of the keyboard, so it stays on screen) -> a neighbour registers.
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
  // Miss once with the delete key, then type the first word correctly.
  const del = await keyCenter(page, 'delete');
  await page.touchscreen.tap(del.x, del.y);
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
