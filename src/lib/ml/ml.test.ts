import { describe, expect, it } from 'vitest';
import { arpsRate, fitArpsDecline } from './arps';
import { fitWeightedRegression, predict } from './regression';
import { baseline, detectAnomalies, zScore } from './anomaly';
import { pearson, solve } from './stats';

describe('Arps decline', () => {
  it('recovers a synthetic exponential decline (qi=500, di=0.001)', () => {
    const qi = 500;
    const di = 0.001;
    const ts = Array.from({ length: 90 }, (_, i) => i);
    const qs = ts.map((t) => qi * Math.exp(-di * t));
    const res = fitArpsDecline(ts, qs);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.model.kind).toBe('exponential');
    expect(res.model.qi).toBeGreaterThan(480);
    expect(res.model.di).toBeGreaterThan(0.0008);
    expect(res.model.di).toBeLessThan(0.0013);
    expect(res.r2).toBeGreaterThan(0.98);
  });

  it('recovers a synthetic hyperbolic decline (qi=500, di=0.004, b=0.5)', () => {
    const qi = 500;
    const di = 0.004;
    const b = 0.5;
    const ts = Array.from({ length: 365 }, (_, i) => i);
    const qs = ts.map((t) => qi * (1 + b * di * t) ** (-1 / b));
    const res = fitArpsDecline(ts, qs);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.model.kind).toBe('hyperbolic');
    expect(res.model.b).toBeGreaterThan(0.4);
    expect(res.model.b).toBeLessThan(0.6);
    const proj = arpsRate(res.model, 30);
    const expected = qi * (1 + b * di * 30) ** (-1 / b);
    expect(proj).toBeCloseTo(expected, 1);
  });

  it('returns INSUFFICIENT_DATA below the minimum points', () => {
    const ts = Array.from({ length: 10 }, (_, i) => i);
    const qs = ts.map((t) => 500 * Math.exp(-0.001 * t));
    const res = fitArpsDecline(ts, qs);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('INSUFFICIENT_DATA');
  });
});

describe('weighted multivariate regression', () => {
  it('predicts exactly on noiseless data', () => {
    // y = 10 + 2*x1 + 3*x2 (4 features with two zero columns)
    const X: number[][] = [];
    const y: number[] = [];
    for (let i = 0; i < 60; i++) {
      const x1 = i;
      const x2 = (i % 7) * 2;
      X.push([x1, x2, 0, 1]);
      y.push(10 + 2 * x1 + 3 * x2);
    }
    const w = X.map(() => 1);
    const res = fitWeightedRegression(X, y, w);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(predict(res.model, [5, 4, 0, 1])).toBeCloseTo(10 + 10 + 12, 3);
  });

  it('reaches a high R2 on noisy data and handles recency weights', () => {
    const X: number[][] = [];
    const y: number[] = [];
    let noise = 0.11;
    for (let i = 0; i < 120; i++) {
      noise = (noise * 1103515245 + 12345) % 1000 / 1000;
      const x1 = i;
      X.push([x1, 1, 0, 0]);
      y.push(20 - 0.1 * x1 + (noise - 0.5) * 2);
    }
    const w = X.map((_, i) => 0.99 ** (120 - i));
    const res = fitWeightedRegression(X, y, w);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.r2).toBeGreaterThan(0.9);
  });

  it('returns INSUFFICIENT_DATA when rows are few', () => {
    const res = fitWeightedRegression([[1, 2, 3, 4]], [10], [1]);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('INSUFFICIENT_DATA');
  });

  it('returns NO_VARIANCE for a constant target', () => {
    const X = Array.from({ length: 40 }, (_, i) => [i, 1, 0, 0]);
    const y = X.map(() => 5);
    const w = X.map(() => 1);
    const res = fitWeightedRegression(X, y, w);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('NO_VARIANCE');
  });
});

describe('Z-Score anomaly detection', () => {
  const history = {
    thp: Array.from({ length: 30 }, (_, i) => 9 + (i % 3)),
    cp: Array.from({ length: 30 }, () => 20),
    pip: Array.from({ length: 30 }, (_, i) => 236 + (i % 5)),
  };

  it('alerts when a pressure exceeds 2 SD of history', () => {
    const { alerts } = detectAnomalies({ thp: 30, cp: 20, pip: 238 }, history, { minPoints: 7, zLimit: 2 });
    expect(alerts.map((a) => a.metric)).toContain('thp');
    expect(alerts.find((a) => a.metric === 'thp')?.z).toBeGreaterThan(2);
  });

  it('does not alert within the normal band', () => {
    const { alerts } = detectAnomalies({ thp: 10, cp: 20, pip: 238 }, history, { minPoints: 7, zLimit: 2 });
    expect(alerts).toHaveLength(0);
  });

  it('reports building metrics when history is short', () => {
    const { building } = detectAnomalies({ thp: 10 }, { thp: [9, 9, 10], cp: [], pip: [] }, { minPoints: 7, zLimit: 2 });
    expect(building).toEqual(['thp']);
  });

  it('never alerts on flat history (sd = 0)', () => {
    const base = baseline(history.cp);
    expect(zScore(20, base)).toBe(0);
    const { alerts } = detectAnomalies({ cp: 20 }, history, { minPoints: 7, zLimit: 2 });
    expect(alerts.find((a) => a.metric === 'cp')).toBeUndefined();
  });
});

describe('stats utilities', () => {
  it('solves small linear systems (Gauss-Jordan)', () => {
    const x = solve([[2, 1], [1, 3]], [5, 10]);
    expect(x[0]).toBeCloseTo(1, 6);
    expect(x[1]).toBeCloseTo(3, 6);
  });

  it('computes Pearson correlation correctly', () => {
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1, 6);
    expect(pearson([1, 2, 3, 4], [8, 6, 4, 2])).toBeCloseTo(-1, 6);
    expect(pearson([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 6);
  });
});

describe('Arps family (exponential / hyperbolic / harmonic)', () => {
  it('fits all three families; harmonic recovers its synthetic parameters', async () => {
    const { fitArpsFamily } = await import('./arps');
    const qi = 500;
    const di = 0.004;
    const ts = Array.from({ length: 200 }, (_, i) => i);
    const qsHarm = ts.map((t) => qi / (1 + di * t)); // harmonic b = 1
    const fam = fitArpsFamily(ts, qsHarm);
    expect(fam.exponential.ok).toBe(true);
    expect(fam.harmonic.ok).toBe(true);
    if (fam.harmonic.ok && fam.exponential.ok) {
      expect(fam.harmonic.model.qi).toBeGreaterThan(480);
      expect(fam.harmonic.model.qi).toBeLessThan(520);
      expect(fam.harmonic.model.di).toBeGreaterThan(0.002);
      expect(fam.harmonic.model.di).toBeLessThan(0.006);
      expect(fam.harmonic.model.b).toBe(1);
      // Harmonic should beat exponential on harmonic data.
      expect(fam.harmonic.r2).toBeGreaterThanOrEqual(fam.exponential.r2);
    }
  });

  it('recovers hyperbolic data with the hyperbolic family fit', async () => {
    const { fitArpsFamily } = await import('./arps');
    const qi = 500;
    const di = 0.004;
    const b = 0.5;
    const ts = Array.from({ length: 365 }, (_, i) => i);
    const qs = ts.map((t) => qi * (1 + b * di * t) ** (-1 / b));
    const fam = fitArpsFamily(ts, qs);
    expect(fam.hyperbolic.ok).toBe(true);
    if (fam.hyperbolic.ok) {
      expect(fam.hyperbolic.model.b).toBeGreaterThan(0.4);
      expect(fam.hyperbolic.model.b).toBeLessThan(0.6);
      expect(fam.hyperbolic.r2).toBeGreaterThan(0.99);
    }
  });
});

describe('Arps cumulative & economic-limit time', () => {
  it('matches the analytic exponential integral', async () => {
    const { arpsCumulative } = await import('./arps');
    const m = { kind: 'exponential' as const, qi: 500, di: 0.01, b: 0, r2: 1, n: 10 };
    const np = arpsCumulative(m, 0, 10);
    const analytic = (500 / 0.01) * (1 - Math.exp(-0.1));
    expect(np).toBeCloseTo(analytic, 1);
    // numeric cross-check (midpoint rule, exact step count)
    let num = 0;
    const n = 2000;
    for (let i = 0; i < n; i++) num += 500 * Math.exp(-0.01 * ((i + 0.5) * (10 / n))) * (10 / n);
    expect(Math.abs(np - num) / analytic).toBeLessThan(0.0001);
  });

  it('matches numeric integration for harmonic and hyperbolic', async () => {
    const { arpsCumulative, arpsRate } = await import('./arps');
    for (const b of [1, 0.5]) {
      const m = { kind: (b === 1 ? 'harmonic' : 'hyperbolic') as 'harmonic' | 'hyperbolic', qi: 300, di: 0.002, b, r2: 1, n: 50 };
      const np = arpsCumulative(m, 20, 120);
      let num = 0;
      const n = 4000;
      const h = 100 / n;
      for (let i = 0; i < n; i++) num += arpsRate(m, 20 + (i + 0.5) * h) * h;
      expect(Math.abs(np - num) / np).toBeLessThan(0.001);
    }
  });

  it('computes the day the rate reaches the economic limit', async () => {
    const { arpsTimeToRate, arpsRate } = await import('./arps');
    const m = { kind: 'exponential' as const, qi: 500, di: 0.01, b: 0, r2: 1, n: 10 };
    const t = arpsTimeToRate(m, 5);
    expect(arpsRate(m, t)).toBeCloseTo(5, 3);
  });
});
