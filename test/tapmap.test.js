import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectTap } from '../src/tapmap.js';
import { computeLayout, keyById, center } from '../src/layout.js';

test('projects a tap relative to the intended key, scaling x by width', () => {
  const L = computeLayout(430);
  const c = center(keyById(L, 'n'));
  const p = projectTap(L, { intended: 'n', dx: 10, dy: 5, kbW: 390 });
  assert.ok(Math.abs(p.x - (c.x + (10 * 430) / 390)) < 1e-9);
  assert.equal(p.y, c.y + 5);
});

test('unknown keys are skipped', () => {
  assert.equal(projectTap(computeLayout(390), { intended: '?', dx: 0, dy: 0, kbW: 390 }), null);
});
