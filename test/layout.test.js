import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeLayout, hitTest, keyById, center, ROWS, classifyMiss, isSlipTap } from '../src/layout.js';

const L = computeLayout(414);

test('has every letter, space and the modifier keys', () => {
  for (const c of ROWS.flat()) assert.ok(keyById(L, c), c);
  for (const id of ['space', 'shift', 'delete', 'numbers', 'return']) assert.ok(keyById(L, id), id);
});

// Pixel edges measured from Jason's iPhone 11 screenshot (2x), halved to points.
const MEASURED_414 = {
  q: [13, 81, 104, 193], p: [746, 814, 104, 193],
  a: [54, 122, 216, 305], l: [705, 773, 216, 305],
  shift: [13, 106, 328, 417], z: [135, 204, 328, 417], m: [624, 692, 328, 417], delete: [721, 814, 328, 417],
  numbers: [13, 204, 440, 529], space: [217, 611, 440, 529], return: [624, 814, 440, 529],
};

test('at 414pt wide, keys match the iPhone 11 screenshot within 1pt', () => {
  const L414 = computeLayout(414);
  for (const [id, [x0, x1, y0, y1]] of Object.entries(MEASURED_414)) {
    const k = keyById(L414, id);
    const got = [k.x, k.x + k.w, k.y, k.y + k.h];
    const want = [x0 / 2, (x1 + 1) / 2, y0 / 2, (y1 + 1) / 2];
    got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= 1, `${id} edge ${i}: ${v} vs ${want[i]}`));
  }
  assert.equal(L414.height, 345);
});

test('keys do not overlap', () => {
  for (const a of L.keys) {
    for (const b of L.keys) {
      if (a === b) continue;
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      assert.ok(!overlap, `${a.id} overlaps ${b.id}`);
    }
  }
});

test('touches just above the top row hit the predictive bar, like iOS', () => {
  const q = keyById(L, 'q');
  assert.equal(hitTest(L, q.x + 5, q.y - 2).id, 'q');
  assert.equal(hitTest(L, q.x + 5, q.y - 7).id, 'suggest');
});

test('a tap at the center of each key registers that key', () => {
  for (const k of L.keys) {
    const c = center(k);
    assert.equal(hitTest(L, c.x, c.y).id, k.id);
  }
});

test('taps in the gap go to the nearest key (no dead zones)', () => {
  const s = keyById(L, 's');
  const d = keyById(L, 'd');
  const gapMid = (s.x + s.w + d.x) / 2;
  const y = center(s).y;
  assert.equal(hitTest(L, gapMid - 0.5, y).id, 's');
  assert.equal(hitTest(L, gapMid + 0.5, y).id, 'd');
});

test('a tap just right of a key edge registers the neighbor', () => {
  const n = keyById(L, 'n');
  const c = center(n);
  // Aim for n but land 0.6 key-widths to the right -> m.
  assert.equal(hitTest(L, c.x + n.w * 0.6 + 3, c.y).id, 'm');
});

test('taps outside the keyboard snap to the nearest key', () => {
  assert.equal(hitTest(L, 30, -20).id, 'suggest');
  assert.equal(hitTest(L, 500, 240).id, 'return');
});

test('home row is inset by half a key relative to the top row', () => {
  const q = keyById(L, 'q');
  const a = keyById(L, 'a');
  assert.ok(Math.abs(a.x - (q.x + (q.w + 6) / 2)) < 1e-9);
});

test('scales to other widths', () => {
  const small = computeLayout(320);
  const big = computeLayout(430);
  assert.ok(keyById(small, 'q').w < keyById(big, 'q').w);
  assert.equal(small.height, big.height);
});

test('hiding the prediction bar drops its hit area and moves the keys up', () => {
  const off = computeLayout(414, { bar: false });
  assert.equal(keyById(off, 'suggest'), null);
  assert.ok(keyById(off, 'q').y < keyById(L, 'q').y);
  assert.equal(hitTest(off, 30, 2).id, 'q');
});

test('classifyMiss: near neighbors are aim misses, far keys are spelling slips', () => {
  const o = keyById(L, 'o');
  const at = (id) => center(keyById(L, id));
  for (const id of ['p', 'i', 'k', 'l']) assert.equal(classifyMiss(L, o, at(id).x, at(id).y), 'aim', id);
  for (const id of ['m', 'u', 't', 'a', 'space']) assert.equal(classifyMiss(L, o, at(id).x, at(id).y), 'slip', id);
  // Anything more than a key width past the target's edge is a slip, even on a neighbor's far side.
  const i = keyById(L, 'i');
  assert.equal(classifyMiss(L, o, i.x + 2, at('i').y), 'slip');
});

test('isSlipTap judges old taps (no slip field) from their offsets', () => {
  const kw = 34.7, kh = 45;
  const base = { keyW: kw, keyH: kh };
  assert.equal(isSlipTap({ ...base, intended: 'y', registered: 'o', dx: 81, dy: 0 }), true, 'two keys over');
  assert.equal(isSlipTap({ ...base, intended: 'y', registered: 'space', dx: -30, dy: 168 }), true, 'three rows down');
  assert.equal(isSlipTap({ ...base, intended: 'y', registered: 'u', dx: 24, dy: 3 }), false, 'neighbor');
  assert.equal(isSlipTap({ ...base, intended: 'y', registered: 'y', dx: 90, dy: 0 }), false, 'a hit is never a slip');
  assert.equal(isSlipTap({ ...base, intended: 'y', registered: 'o', dx: 81, dy: 0, slip: 0 }), false, 'explicit flag wins');
  assert.equal(isSlipTap({ ...base, intended: 'y', registered: 'u', dx: 1, dy: 1, slip: 1 }), true);
});
