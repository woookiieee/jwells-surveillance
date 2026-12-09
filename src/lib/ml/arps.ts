// Arps Decline Curve Analysis with the three classic families, per domain
// practice: exponential (b = 0), hyperbolic (0 < b < 1), harmonic (b = 1).
// All three are fitted; which line to project with is the engineer's call
// (the UI lets them pick; BIC only provides an "auto" recommendation).
// q(t) = qi * e^(-di*t) | qi * (1 + b*di*t)^(-1/b), b=1 -> harmonic.

import { linearFit, mean } from './stats';
import type { ModelResult } from './train';

export type ArpsKind = 'exponential' | 'hyperbolic' | 'harmonic';

export interface ArpsFit {
  kind: ArpsKind;
  qi: number;
  di: number;
  b: number; // 0 exponential, 1 harmonic, (0,1) hyperbolic
  r2: number;
  n: number;
}

export const arpsRate = (m: ArpsFit, t: number): number =>
  m.b === 0 ? m.qi * Math.exp(-m.di * t) : m.qi * (1 + m.b * m.di * t) ** (-1 / m.b);

export const MIN_POINTS_EXP = 14;
export const MIN_POINTS_HYP = 20;

const r2Of = (ts: number[], qs: number[], rate: (t: number) => number): number => {
  const qMean = mean(qs);
  let ssRes = 0;
  let ssTot = 0;
  ts.forEach((t, i) => {
    ssRes += (rate(t) - qs[i]) ** 2;
    ssTot += (qs[i] - qMean) ** 2;
  });
  return ssTot > 0 ? 1 - ssRes / ssTot : 0;
};

// One explicit fit per family; each returns INSUFFICIENT_DATA on its own
// minimum so the UI can show which methods are available for this well.
export function fitArpsFamily(ts: number[], qs: number[]): {
  exponential: ModelResult<ArpsFit>;
  hyperbolic: ModelResult<ArpsFit>;
  harmonic: ModelResult<ArpsFit>;
} {
  if (ts.length < MIN_POINTS_EXP || qs.some((q) => q <= 0)) {
    const no = { ok: false as const, reason: 'INSUFFICIENT_DATA' as const, n: ts.length };
    return { exponential: no, hyperbolic: no, harmonic: no };
  }

  // Exponential: ln q linear in t.
  const exp = linearFit(ts, qs.map((q) => Math.log(q)));
  const expFit: ArpsFit = {
    kind: 'exponential',
    qi: Math.exp(exp.a),
    di: -exp.b,
    b: 0,
    r2: r2Of(ts, qs, (t) => expFitRate(exp.a, exp.b, t)),
    n: qs.length,
  };

  // Harmonic (b = 1): q^-1 linear in t, qi = 1/A, di = B/A.
  const harm = linearFit(ts, qs.map((q) => 1 / q));
  const harmonic: ModelResult<ArpsFit> =
    harm.a > 0
      ? {
          ok: true,
          model: {
            kind: 'harmonic',
            qi: 1 / harm.a,
            di: harm.b / harm.a,
            b: 1,
            r2: r2Of(ts, qs, (t) => (1 / harm.a) * (1 + (harm.b / harm.a) * t) ** -1),
            n: qs.length,
          },
          r2: r2Of(ts, qs, (t) => (1 / harm.a) * (1 + (harm.b / harm.a) * t) ** -1),
          n: qs.length,
        }
      : { ok: false, reason: 'NO_VARIANCE', n: qs.length };

  // Hyperbolic: for each b, q^-b linear in t; grid 0.05..0.95, best SSE.
  let hyperbolic: ModelResult<ArpsFit> =
    ts.length < MIN_POINTS_HYP
      ? { ok: false, reason: 'INSUFFICIENT_DATA', n: ts.length }
      : { ok: false, reason: 'INSUFFICIENT_DATA', n: ts.length };
  if (ts.length >= MIN_POINTS_HYP) {
    let bestHyp: ArpsFit | null = null;
    for (let k = 1; k <= 19; k++) {
      const b = k / 20;
      const fit = linearFit(ts, qs.map((q) => q ** -b));
      const A = fit.a;
      const B = fit.b;
      if (A <= 0) continue;
      const cand: ArpsFit = {
        kind: 'hyperbolic',
        qi: A ** (-1 / b),
        di: B / (A * b),
        b,
        r2: 0,
        n: qs.length,
      };
      if (!bestHyp || r2Of(ts, qs, (t) => arpsRate(cand, t)) > bestHyp.r2) {
        cand.r2 = r2Of(ts, qs, (t) => arpsRate(cand, t));
        bestHyp = cand;
      }
    }
    if (bestHyp) hyperbolic = { ok: true, model: bestHyp, r2: bestHyp.r2, n: qs.length };
  }

  return { exponential: { ok: true, model: expFit, r2: expFit.r2, n: qs.length }, hyperbolic, harmonic };
}

const expFitRate = (a: number, b: number, t: number): number => Math.exp(a + b * t);

// Auto pick by BIC across all three families (2 params for exp/harmonic,
// 3 for hyperbolic) so hyperbolic must clearly win to be recommended.
export function fitArpsDecline(ts: number[], qs: number[]): ModelResult<ArpsFit> {
  if (ts.length < MIN_POINTS_EXP || qs.some((q) => q <= 0)) {
    return { ok: false, reason: 'INSUFFICIENT_DATA', n: ts.length };
  }
  const family = fitArpsFamily(ts, qs);
  const candidates: ArpsFit[] = [];
  if (family.exponential.ok) candidates.push(family.exponential.model);
  if (family.harmonic.ok) candidates.push(family.harmonic.model);
  if (family.hyperbolic.ok) candidates.push(family.hyperbolic.model);
  if (candidates.length === 0) return { ok: false, reason: 'INSUFFICIENT_DATA', n: ts.length };

  const sse = (m: ArpsFit) => ts.reduce((acc, t, i) => acc + (arpsRate(m, t) - qs[i]) ** 2, 0);
  const bic = (m: ArpsFit) => {
    const params = m.kind === 'hyperbolic' ? 3 : 2;
    return qs.length * Math.log(sse(m) / qs.length) + params * Math.log(qs.length);
  };
  const best = candidates.reduce((acc, c) => (bic(c) < bic(acc) ? c : acc));
  return { ok: true, model: best, r2: best.r2, n: qs.length };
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

// Analytic cumulative production (bbl) between two day offsets from the fit
// start: Np = integral of q(t) dt.
//   exponential: qi/di (e^-di t1 - e^-di t2)
//   harmonic:    qi/di ln((1+di t2)/(1+di t1))
//   hyperbolic:  qi/(di(b-1)) [(1+b di t2)^(1-1/b) - (1+b di t1)^(1-1/b)]
export function arpsCumulative(m: ArpsFit, t1: number, t2: number): number {
  if (t2 <= t1) return 0;
  if (m.b === 0) return (m.qi / m.di) * (Math.exp(-m.di * t1) - Math.exp(-m.di * t2));
  if (Math.abs(m.b - 1) < 1e-9) {
    return (m.qi / m.di) * Math.log((1 + m.di * t2) / (1 + m.di * t1));
  }
  const f = (t: number) => Math.pow(1 + m.b * m.di * t, 1 - 1 / m.b);
  return (m.qi / (m.di * (m.b - 1))) * (f(t2) - f(t1));
}

// Day offset (from fit start) where the rate reaches an economic limit.
// Returns Infinity for declines that never reach the limit.
export function arpsTimeToRate(m: ArpsFit, qLimit: number): number {
  if (qLimit <= 0 || m.di <= 0 || m.qi <= qLimit) return Infinity;
  if (m.b === 0) return Math.log(m.qi / qLimit) / m.di;
  if (Math.abs(m.b - 1) < 1e-9) return (m.qi / qLimit - 1) / m.di;
  return (Math.pow(m.qi / qLimit, m.b) - 1) / (m.b * m.di);
}
