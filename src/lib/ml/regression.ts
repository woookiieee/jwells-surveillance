// Weighted multivariate linear regression. Features are standardized, so the
// beta coefficients are comparable across units (Psi vs Hz vs hours).

import { solve } from './stats';
import type { ModelResult } from './train';

export interface RegressionFit {
  means: number[];
  stds: number[];
  yMean: number;
  yStd: number;
  beta: number[]; // [intercept, ...normalized feature coefficients]
  r2: number;
  n: number;
}

export const MIN_ROWS_REGRESSION = 20;

export function fitWeightedRegression(
  X: number[][],
  y: number[],
  w: number[],
): ModelResult<RegressionFit> {
  if (X.length < MIN_ROWS_REGRESSION || y.length < MIN_ROWS_REGRESSION) {
    return { ok: false, reason: 'INSUFFICIENT_DATA', n: y.length };
  }
  const sw = w.reduce((a, b) => a + b, 0);
  if (sw <= 0) return { ok: false, reason: 'NO_VARIANCE', n: y.length };
  const wmean = (vals: number[]) => vals.reduce((a, v, i) => a + v * w[i], 0) / sw;

  const means = X[0].map((_, j) => wmean(X.map((row) => row[j])));
  const stds = means.map((m, j) => Math.sqrt(wmean(X.map((row) => (row[j] - m) ** 2))));
  const yMean = wmean(y);
  const yStd = Math.sqrt(wmean(y.map((v) => (v - yMean) ** 2)));

  if (yStd === 0 || stds.every((s) => s === 0)) {
    return { ok: false, reason: 'NO_VARIANCE', n: y.length };
  }

  // Drop (near-)zero-variance feature columns: they are absorbed by the
  // intercept and make the normal equation singular. A tolerance is needed
  // because weighted means of constant columns round to ~1e-16, not exactly 0.
  const VAR_TOL = 1e-8;
  const kept = stds.map((s, j) => (s > VAR_TOL ? j : -1)).filter((j) => j >= 0);
  if (kept.length === 0) return { ok: false, reason: 'NO_VARIANCE', n: y.length };

  const Z = X.map((row) => [1, ...kept.map((j) => (row[j] - means[j]) / stds[j])]);
  const zy = y.map((v) => (v - yMean) / yStd);

  // Weighted normal equation: (Z^T W Z) * beta = Z^T W * zy
  const A = Z[0].map((_, j) =>
    Z[0].map((_, k) => Z.reduce((acc, row, i) => acc + row[j] * w[i] * row[k], 0)),
  );
  const B = Z[0].map((_, j) => Z.reduce((acc, row, i) => acc + row[j] * w[i] * zy[i], 0));
  const betaKept = solve(A, B);
  if (betaKept.some((v) => !Number.isFinite(v))) return { ok: false, reason: 'NO_VARIANCE', n: y.length };

  // Map coefficients back to full feature space (0 for dropped columns).
  const beta = [betaKept[0], ...X[0].map((_, j) => (kept.includes(j) ? betaKept[1 + kept.indexOf(j)] : 0))];

  let ssRes = 0;
  let ssTot = 0;
  Z.forEach((row, i) => {
    const pred = row.reduce((acc, z, j) => acc + z * betaKept[j], 0);
    ssRes += w[i] * (zy[i] - pred) ** 2;
    ssTot += w[i] * zy[i] ** 2;
  });
  const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;
  return { ok: true, model: { means, stds, yMean, yStd, beta, r2, n: y.length }, r2, n: y.length };
}

export function predict(m: RegressionFit, x: number[]): number {
  const z = [1, ...x.map((v, j) => (v - m.means[j]) / (m.stds[j] || 1))];
  const zy = z.reduce((acc, zi, j) => acc + zi * m.beta[j], 0);
  return zy * m.yStd + m.yMean;
}

export const regressionProjection = (
  m: RegressionFit,
  baseline: number[],
  daysAhead: number,
): { t: number; q: number }[] =>
  Array.from({ length: daysAhead + 1 }, (_, t) => ({ t, q: predict(m, baseline) }));
