// Budget comparison for bench/run.mjs, kept separate so it can be unit tested (bench/budget.test.mjs).

export const DEFAULT_TOLERANCE = { p50: 0.35, p95: 0.5, minMs: 4 };
const r2 = (x) => Math.round(x * 100) / 100;

// A stat fails when it is over budget * (1 + tolerance) AND more than minMs over the budget.
// Returns one row per measured scene: { id, ...measured, budget, status: 'ok' | 'over' | 'new', reasons }.
export function checkBudget(results, budget, tolerance = {}) {
  const tol = { ...DEFAULT_TOLERANCE, ...tolerance };
  return Object.entries(results).map(([id, m]) => {
    const b = budget?.scenes?.[id];
    if (!b) return { id, ...m, budget: null, status: 'new', reasons: [] };
    const reasons = [];
    for (const k of ['p50', 'p95']) {
      if (typeof b[k] !== 'number') continue;
      const limit = b[k] * (1 + tol[k]);
      if (m[k] > limit && m[k] - b[k] > tol.minMs) reasons.push(`${k} ${m[k]} ms > ${r2(limit)} ms (budget ${b[k]} ms +${Math.round(tol[k] * 100)}%)`);
    }
    return { id, ...m, budget: b, status: reasons.length ? 'over' : 'ok', reasons };
  });
}
