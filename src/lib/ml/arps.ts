// Arps Decline Curve Analysis (exponential & hyperbolic), selected by BIC.
// q(t) = qi * e^(-di*t) for exponential; qi * (1 + b*di*t)^(-1/b) hyperbolic.

import { linearFit, mean } from './stats';
import type { ModelResult } from './train';

export interface ArpsFit {
  kind: 'exponential' | 'hyperbolic';
  qi: number;
  di: number;
  b: number; // 0 for exponential
  r2: number;
  n: number;
}

export const arpsRate = (m: ArpsFit, t: number): number =>
  m.b === 0 ? m.qi * Math.exp(-m.di * t) : m.qi * (1 + m.b * m.di * t) ** (-1 / m.b);

export const MIN_POINTS_EXP = 14;
export const MIN_POINTS_HYP = 20;

export function fitArpsDecline(ts: number[], qs: number[]): ModelResult<ArpsFit> {
  if (ts.length < MIN_POINTS_EXP) return { ok: false, reason: 'INSUFFICIENT_DATA', n: ts.length };
  if (qs.some((q) => q <= 0)) return { ok: false, reason: 'INSUFFICIENT_DATA', n: ts.length };

  const candidates: ArpsFit[] = [];
  const exp = linearFit(ts, qs.map((q) => Math.log(q)));
  candidates.push({
    kind: 'exponential',
    qi: Math.exp(exp.a),
    di: -exp.b,
    r2: 0,
    n: qs.length,
    b: 0,
  });

  if (ts.length >= MIN_POINTS_HYP) {
    for (let k = 1; k <= 19; k++) {
      const b = k / 20;
      const fit = linearFit(ts, qs.map((q) => q ** -b));
      const A = fit.a;
      const B = fit.b;
      if (A <= 0) continue;
      candidates.push({
        kind: 'hyperbolic',
        qi: A ** (-1 / b),
        di: B / (A * b),
        b,
        r2: 0,
        n: qs.length,
      });
    }
  }

  const sse = (m: ArpsFit) => ts.reduce((acc, t, i) => acc + (arpsRate(m, t) - qs[i]) ** 2, 0);
  const bic = (m: ArpsFit) => {
    const params = m.kind === 'hyperbolic' ? 3 : 2;
    return qs.length * Math.log(sse(m) / qs.length) + params * Math.log(qs.length);
  };
  const best = candidates.reduce((acc, c) => (bic(c) < bic(acc) ? c : acc));

  const qMean = mean(qs);
  const sst = qs.reduce((acc, q) => acc + (q - qMean) ** 2, 0);
  const r2 = sst > 0 ? 1 - sse(best) / sst : 0;
  return { ok: true, model: { ...best, r2 }, r2, n: qs.length };
}

// Projection: daysAhead points measured from the END of the training window.
// t is measured from the window start (qi), so callers pass startT = the last
// day index of the fitted window to continue the decline into the future.
export const forecastArps = (
  m: ArpsFit,
  daysAhead: number,
  startT = 0,
): { t: number; q: number }[] =>
  Array.from({ length: daysAhead + 1 }, (_, t) => ({ t, q: arpsRate(m, startT + t) }));
