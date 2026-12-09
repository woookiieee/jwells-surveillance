// Training pipeline: groups rows per well, retrains on every data change,
// wraps results so the UI knows whether a prediction may be shown.
// Per-well models, because each well has its own historical baseline.

import type { DailyRecord } from '../types';
import { WEATHER_INTENSITY } from '../wells';
import { fitArpsDecline, fitArpsFamily, type ArpsFit } from './arps';
import { fitWeightedRegression, predict, type RegressionFit } from './regression';
import { pearson } from './stats';

export type ModelResult<T> =
  | { ok: true; model: T; r2: number; n: number }
  | { ok: false; reason: 'INSUFFICIENT_DATA' | 'NO_VARIANCE'; n: number };

export interface WellModels {
  wellId: string;
  arps: ModelResult<ArpsFit>; // auto (BIC) pick, used for dashboard previews
  arpsStartT: number; // last day index of the fitted window (projection offset)
  arpsWindow: { start: string; end: string }; // real dates of the fitted window
  // All three Arps families fitted explicitly; the engineer picks the line.
  arpsFits: {
    exponential: ModelResult<ArpsFit>;
    hyperbolic: ModelResult<ArpsFit>;
    harmonic: ModelResult<ArpsFit>;
  };
  regression: ModelResult<RegressionFit>;
  correlations: { hours: number; hz: number; pip: number; weather: number; thp: number };
  trainedAt: string;
  nPoints: number;
}

export interface TrainConfig {
  arpsWindowDays: number; // rolling window for decline fit
}

export const DEFAULT_TRAIN_CONFIG: TrainConfig = { arpsWindowDays: 90 };

export function dayIndex(dateIso: string, originIso: string): number {
  const a = new Date(`${dateIso}T00:00:00`).getTime();
  const b = new Date(`${originIso}T00:00:00`).getTime();
  return Math.round((a - b) / 86400000);
}

// Feature vector of one daily record: [online hours, ESP Hz or SSP strokes
// per minute, intake pressure (or THP when unmeasured), weather intensity].
// Exported so the what-if simulation asks the model questions in the same
// feature space the model was trained on.
export function rowFeatures(r: DailyRecord): number[] {
  return [r.online_hours, r.esp_hz ?? r.spm ?? 0, r.pip_avg_psi ?? r.thp_psi, WEATHER_INTENSITY[r.weather] ?? 0];
}

function buildFeatures(rows: DailyRecord[]): { X: number[][]; y: number[] } {
  const X = rows.map(rowFeatures);
  const y = rows.map((r) => r.bopd);
  return { X, y };
}

export function trainWell(
  rows: DailyRecord[],
  config: TrainConfig = DEFAULT_TRAIN_CONFIG,
): WellModels {
  const sorted = [...rows]
    .filter((r) => Number.isFinite(r.bopd))
    .sort((a, b) => (a.date < b.date ? -1 : 1));

  const wellId = sorted[0]?.well_id ?? '';
  const trainedAt = new Date().toISOString();

  if (sorted.length === 0) {
    return {
      wellId,
      arps: { ok: false, reason: 'INSUFFICIENT_DATA', n: 0 },
      arpsStartT: 0,
      arpsWindow: { start: sorted[0]?.date ?? '', end: sorted.at(-1)?.date ?? '' },
      arpsFits: {
        exponential: { ok: false, reason: 'INSUFFICIENT_DATA', n: 0 },
        hyperbolic: { ok: false, reason: 'INSUFFICIENT_DATA', n: 0 },
        harmonic: { ok: false, reason: 'INSUFFICIENT_DATA', n: 0 },
      },
      regression: { ok: false, reason: 'INSUFFICIENT_DATA', n: 0 },
      correlations: { hours: 0, hz: 0, pip: 0, weather: 0, thp: 0 },
      trainedAt,
      nPoints: 0,
    };
  }

  // --- Arps on the rolling window; shut-in days (0 online hours) and
  // zero-production days are not decline and are excluded so the intermittent
  // cycle or a suspended day does not skew (or block) the fit ---
  const window = sorted
    .slice(-config.arpsWindowDays)
    .filter((r) => r.online_hours > 0 && r.bopd > 0);
  const ts = window.map((r) => dayIndex(r.date, window[0].date));
  const qs = window.map((r) => r.bopd);
  const arps = fitArpsDecline(ts, qs);
  const arpsStartT = ts.length > 0 ? ts[ts.length - 1] : 0;
  const arpsFits = fitArpsFamily(ts, qs);
  const arpsWindow = { start: window[0]?.date ?? '', end: window.at(-1)?.date ?? '' };

  // --- Weighted regression with recency weights w = 0.99^(age in days) ---
  const lastDate = sorted[sorted.length - 1].date;
  const weights = sorted.map((r) => 0.99 ** Math.max(0, dayIndex(lastDate, r.date)));
  const { X, y } = buildFeatures(sorted);
  const regression = fitWeightedRegression(X, y, weights);

  // --- Pearson correlations for the influence panel ---
  const target = sorted.map((r) => r.bopd);
  const col = (pick: (r: DailyRecord) => number) => sorted.map(pick);
  return {
    wellId,
    arps,
    arpsStartT,
    arpsWindow,
    arpsFits,
    regression,
    correlations: {
      hours: pearson(col((r) => r.online_hours), target),
      hz: pearson(col((r) => r.esp_hz ?? r.spm ?? 0), target),
      pip: pearson(col((r) => r.pip_avg_psi ?? r.thp_psi), target),
      weather: pearson(col((r) => WEATHER_INTENSITY[r.weather] ?? 0), target),
      thp: pearson(col((r) => r.thp_psi), target),
    },
    trainedAt,
    nPoints: sorted.length,
  };
}

export function trainAll(records: DailyRecord[]): Record<string, WellModels> {
  const byWell = new Map<string, DailyRecord[]>();
  for (const r of records) {
    const list = byWell.get(r.well_id) ?? [];
    list.push(r);
    byWell.set(r.well_id, list);
  }
  const out: Record<string, WellModels> = {};
  for (const [wellId, rows] of byWell) out[wellId] = trainWell(rows);
  return out;
}

// Regression projection: operating conditions held at the latest reading.
// The regression estimates rate from conditions, not from time, so a constant
// baseline gives an honest flat forecast (labeled as such in the UI).
export function projectRegression(
  models: WellModels,
  latest: DailyRecord,
  daysAhead: number,
): { t: number; q: number }[] {
  if (!models.regression.ok) return [];
  const base = [
    latest.online_hours,
    latest.esp_hz ?? latest.spm ?? 0,
    latest.pip_avg_psi ?? latest.thp_psi,
    WEATHER_INTENSITY[latest.weather] ?? 0,
  ];
  const q0 = predict(models.regression.model, base);
  return Array.from({ length: daysAhead + 1 }, (_, t) => ({ t, q: q0 }));
}
