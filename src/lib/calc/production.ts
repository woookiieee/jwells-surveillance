// Production formulas. Field-unit standards: BOPD, BWPD, BFPD, WC %, Psi.
// Compute at full precision, round only when displaying.

import type { DailyRecord, DepthClass, PressureClass, StockKbe, StockMos } from '../types';

export const grossFluid = (bopd: number, bwpd: number): number => bopd + bwpd;

export const waterCut = (bopd: number, bwpd: number): number => {
  const gross = grossFluid(bopd, bwpd);
  return gross > 0 ? (bwpd / gross) * 100 : 0; // shut-in (BFPD = 0) must not yield NaN
};

// PIP delta Psi: Last - Average. Positive means intake pressure built up.
export const pipDeltaPsi = (
  avg: number | null,
  last: number | null,
): number | null => (avg !== null && last !== null ? last - avg : null);

export const submergenceM = (pumpDepthM: number, wflM: number | null): number | null =>
  wflM !== null ? pumpDepthM - wflM : null;

export const hydrostaticPsi = (
  pumpDepthM: number,
  wflM: number | null,
  gradientPsiPerM: number,
): number | null => {
  const sub = submergenceM(pumpDepthM, wflM);
  return sub !== null ? Math.max(0, sub * gradientPsiPerM) : null;
};

export interface PipDisplay {
  value: number | null;
  estimated: boolean;
}

// PIP shown in the UI: the measured average when the report carries one,
// otherwise the sonolog hydrostatic estimate (submergence x gradient), marked
// as an estimate. Never falls back to THP: mirroring THP is what made PIP
// read as 0 on shut-in days even though the paper report carried a real PIP.
export const pipDisplayPsi = (
  pipAvgPsi: number | null,
  pumpDepthM: number,
  wflM: number | null,
  gradientPsiPerM: number,
): PipDisplay => {
  if (pipAvgPsi !== null) return { value: pipAvgPsi, estimated: false };
  const est = hydrostaticPsi(pumpDepthM, wflM, gradientPsiPerM);
  return est !== null && est > 0 ? { value: est, estimated: true } : { value: null, estimated: false };
};

// Display formatting: sub-10 Psi readings (CAL-01 style) keep 2 decimals.
export const fmtPsi = (v: number | null | undefined, naLabel = '—'): string =>
  v === null || v === undefined ? naLabel : v.toFixed(v < 10 ? 2 : 0);

// Last measured PIP in the history (rows ascending by date). PIP is only
// recorded on days with SSP monitoring, so dashboards show this "last known"
// value (with its date) instead of a confusing empty cell.
export function lastKnownPip(rows: DailyRecord[]): { value: number; date: string } | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.pip_avg_psi !== null && r.pip_avg_psi > 0) return { value: r.pip_avg_psi, date: r.date };
  }
  return null;
}

// Mass balance: closing stock is never typed by the operator.
export const closingStockKbe = (
  s: Pick<StockKbe, 'opening_stock' | 'oil_production' | 'crude_transfer'>,
): number => s.opening_stock + s.oil_production - s.crude_transfer;

export const closingStockMos = (
  s: Pick<StockMos, 'opening_stock' | 'prod_receipt' | 'lifting_crude' | 'losses'>,
): number => s.opening_stock + s.prod_receipt - s.lifting_crude - s.losses;

export const availableToLift = (
  s: Pick<StockMos, 'opening_stock' | 'prod_receipt' | 'losses'>,
): number => s.opening_stock + s.prod_receipt - s.losses;

// Stored stock figures are rounded to 6 decimals so they equal the exact
// numeric sums the database check constraints compare against. Binary floats
// drift: 3864.81 + 29.54 - 0.76 evaluates to 3893.5899999999997, not 3893.59,
// which made roughly a third of stock saves fail the constraint.
export const roundStock = (v: number): number => Math.round(v * 1e6) / 1e6;

// Consistency check across days: Opening(n+1) must equal Closing(n).
export const stockCarryGap = (closingPrev: number, openingNext: number): number =>
  Math.abs(openingNext - closingPrev);

export interface Delta {
  abs: number;
  pct: number | null;
}

export const deltaVsPrevious = (latest: number, previous: number | null): Delta => ({
  abs: previous !== null ? latest - previous : latest,
  pct: previous !== null && previous !== 0 ? ((latest - previous) / Math.abs(previous)) * 100 : null,
});

export const psiToBar = (psi: number): number => psi * 0.0689476;
export const psiToKpa = (psi: number): number => psi * 6.894757;

export function classifyDepth(depthM: number): DepthClass {
  if (depthM < 800) return 'shallow';
  if (depthM <= 2000) return 'intermediate';
  if (depthM <= 3500) return 'deep';
  return 'ultra_deep';
}

export const PRESSURE_CLASS_RANGES: Record<PressureClass, { min: number; max: number | null }> = {
  low: { min: 0, max: 50 },
  medium: { min: 50, max: 500 },
  high: { min: 500, max: 2000 },
  ultra_high: { min: 2000, max: null },
};

export function pressureClassFor(psi: number): PressureClass {
  if (psi < 50) return 'low';
  if (psi < 500) return 'medium';
  if (psi < 2000) return 'high';
  return 'ultra_high';
}

// True when psi exceeds the upper bound of the gauge rating category (high backpressure check).
export function exceedsGaugeClass(psi: number, cls: PressureClass): boolean {
  const range = PRESSURE_CLASS_RANGES[cls];
  return range.max !== null && psi > range.max;
}
