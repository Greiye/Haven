import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkBudget } from './budget.mjs';

const budget = { scenes: { a: { p50: 100, p95: 120 }, b: { p50: 10, p95: 12 } } };
const tol = { p50: 0.35, p95: 0.5, minMs: 4 };

test('within tolerance passes', () => {
  const rows = checkBudget({ a: { p50: 134, p95: 179 } }, budget, tol);
  assert.equal(rows[0].status, 'ok');
});

test('p50 over tolerance fails', () => {
  const [row] = checkBudget({ a: { p50: 136, p95: 120 } }, budget, tol);
  assert.equal(row.status, 'over');
  assert.match(row.reasons[0], /^p50 136 ms > 135 ms/);
});

test('p95 over tolerance fails', () => {
  const [row] = checkBudget({ a: { p50: 100, p95: 181 } }, budget, tol);
  assert.equal(row.status, 'over');
  assert.match(row.reasons[0], /^p95/);
});

test('small absolute overshoot below minMs passes', () => {
  // 10 ms budget, 14 ms measured: +40% but only 4 ms over, not more than minMs.
  const [row] = checkBudget({ b: { p50: 14, p95: 12 } }, budget, tol);
  assert.equal(row.status, 'ok');
});

test('scene with no budget is new, not a failure', () => {
  const [row] = checkBudget({ c: { p50: 999, p95: 999 } }, budget, tol);
  assert.equal(row.status, 'new');
});
