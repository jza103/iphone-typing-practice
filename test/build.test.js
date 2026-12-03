import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeBuild, isNewer, BUILD } from '../src/build.js';

test('local runs are a development build that never asks to update', () => {
  assert.equal(BUILD.sha, 'dev');
  assert.equal(describeBuild(), 'Development build');
  assert.equal(isNewer({ sha: 'abc1234', run: 99 }), false);
});

test('describes a stamped build', () => {
  const s = describeBuild({ sha: 'abc1234', run: 14, date: '2026-12-03T05:21:00Z' });
  assert.match(s, /^Build 14 · abc1234 · Dec 3/);
});

test('isNewer compares against the running build', () => {
  const mine = { sha: 'aaa1111', run: 10, date: '' };
  assert.equal(isNewer({ sha: 'bbb2222', run: 11 }, mine), true);
  assert.equal(isNewer({ sha: 'aaa1111', run: 10 }, mine), false);
  assert.equal(isNewer({ sha: 'ccc3333', run: 9 }, mine), false, 'older deploy');
  assert.equal(isNewer(null, mine), false);
});

test('the deploy workflow stamp matches the placeholder in build.js', () => {
  const src = readFileSync(new URL('../src/build.js', import.meta.url), 'utf8');
  const wf = readFileSync(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');
  assert.ok(src.includes("sha: 'dev', run: 0, date: ''"));
  assert.ok(wf.includes("s/sha: 'dev', run: 0, date: ''/"));
});
