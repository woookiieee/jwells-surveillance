// What-if simulation of one production-enhancement method on one well.
//
// Baseline = what the well produces without the intervention: its own Arps
// decline, or a flat recent average when a decline cannot be fitted yet. The
// method changes one operating condition; the resulting uplift factor is
// applied to the baseline. Everything is computed in the browser from the
// same per-well models the Forecast page trains, so no number is invented:
// when the history cannot measure an effect, the result says so.

import type { DailyRecord, Well } from '../types';
import { grossFluid, waterCut } from '../calc/production';
import { arpsRate } from '../ml/arps';
import { predict, type RegressionFit } from '../ml/regression';
import { rowFeatures, type WellModels } from '../ml/train';
import {
  inputByKey,
  methodById,
  type BlockReason,
  type InputKey,
  type MethodDef,
  type MethodId,
  type WellProfile,
} from './methods';

export const HORIZONS = [7, 30, 90] as const;
export type Horizon = (typeof HORIZONS)[number];

// Starting values, taken from the skill's (still unconfirmed) well-type
// thresholds: an intermittent well runs fewer than 12 h a day, a high water
// cut well is at or above 50 %.
export const INTERMITTENT_MAX_HOURS = 12;
export const HIGH_WC_MIN = 50;
const VAR_TOL = 1e-8;

export type Confidence = 'high' | 'medium' | 'low';
export type NoteKind = 'info' | 'warning' | 'critical';
export type Recommendation = 'ok' | 'verify' | 'none';
export type NoteKey =
  | 'basis_regression'
  | 'basis_regression_dead'
  | 'basis_displacement'
  | 'basis_massbalance'
  | 'basis_inflow'
  | 'basis_assumption'
  | 'extrapolation'
  | 'missing_current'
  | 'upper_bound'
  | 'regression_lower'
  | 'invalid_target'
  | 'no_effect'
  | 'negative'
  | 'counterintuitive'
  | 'aggressive'
  | 'history_short'
  | 'uplift_constant'
  | 'payback'
  | 'no_payback';

export interface SimNote {
  key: NoteKey;
  kind: NoteKind;
  params: Record<string, string | number>;
}

export interface WellContext extends WellProfile {
  latest: DailyRecord;
  avgHours7: number;
  wc: number; // % on the latest day
  gross: number; // BFPD on the latest day
  historyDays: number;
}

export interface HorizonRow {
  days: Horizon;
  baseline: number; // bbl
  scenario: number; // bbl
  delta: number; // bbl
  upliftPct: number | null;
}

export interface Economics {
  oilPrice: number; // USD per bbl
  interventionCost: number; // USD
}

export interface SimulationResult {
  ok: true;
  method: MethodDef;
  ctx: WellContext;
  values: Record<InputKey, number>;
  horizon: Horizon;
  baseline: { kind: 'arps' | 'flat'; r2: number | null; n: number; rates: number[] };
  factor: number; // scenario rate / baseline rate, held constant
  rates: number[]; // scenario BOPD, day 1..horizon
  cumulative: { baseline: number[]; scenario: number[]; delta: number[] };
  horizons: HorizonRow[];
  confidence: Confidence;
  notes: SimNote[];
  sensitivity: { key: InputKey; low: number; high: number }[]; // uplift % at -10 % / +10 %
  economics: { paybackDays: number | null; deltaRevenue: number } | null;
  recommendation: Recommendation;
  waterNew: number | null; // BWPD after water shut-off
  waterSaved: number | null; // BWPD removed by water shut-off
}

export type SimulationOutcome =
  | SimulationResult
  | { ok: false; reason: 'NO_DATA' | 'NOT_APPLICABLE'; block: BlockReason | null };

const byDate = (a: DailyRecord, b: DailyRecord) => (a.date < b.date ? -1 : 1);
const round = (v: number, dp: number): number => Math.round(v * 10 ** dp) / 10 ** dp;
const downgrade = (c: Confidence): Confidence => (c === 'high' ? 'medium' : 'low');

export function wellRows(wellId: string, rows: DailyRecord[]): DailyRecord[] {
  return rows.filter((r) => r.well_id === wellId).sort(byDate);
}

export function wellContext(well: Well, rows: DailyRecord[]): WellContext | null {
  const sorted = wellRows(well.id, rows);
  const latest = sorted[sorted.length - 1];
  if (!latest) return null;
  const last7 = sorted.slice(-7);
  const avgHours7 = last7.reduce((acc, r) => acc + r.online_hours, 0) / last7.length;
  const wc = waterCut(latest.bopd, latest.bwpd);
  return {
    lift: well.lift_type,
    intermittent: avgHours7 < INTERMITTENT_MAX_HOURS || latest.op_mode === 'open_shut',
    highWaterCut: wc >= HIGH_WC_MIN,
    latest,
    avgHours7,
    wc,
    gross: grossFluid(latest.bopd, latest.bwpd),
    historyDays: sorted.length,
  };
}

// Starting values for a method, taken from the well's latest report where the
// data has them; engineering defaults otherwise.
export function defaultValues(method: MethodDef, ctx: WellContext): Record<InputKey, number> {
  const { latest } = ctx;
  const out = {} as Record<InputKey, number>;
  for (const input of method.inputs) {
    switch (input.key) {
      case 'hz': out.hz = latest.esp_hz ?? 50; break;
      case 'spm': out.spm = latest.spm ?? 7; break;
      case 'stroke': out.stroke = latest.stroke_length_m ?? 1.5; break;
      case 'hours': out.hours = Math.min(24, round(latest.online_hours, 1)); break;
      case 'wcTarget': out.wcTarget = Math.max(0, round(ctx.wc - 1, 1)); break;
      case 'gross': out.gross = round(ctx.gross, 2); break;
      case 'skinNow': out.skinNow = 10; break;
      case 'skinAfter': out.skinAfter = 0; break;
      case 're': out.re = 500; break;
      case 'rw': out.rw = 0.12; break;
      case 'upliftPct': out.upliftPct = 10; break;
    }
  }
  return out;
}

// Range of one model feature over the well's history (0 = online hours,
// 1 = ESP Hz or SRP strokes per minute).
export function historicalRange(
  rows: DailyRecord[],
  featureIndex: 0 | 1,
): { min: number; max: number } | null {
  const vals = rows
    .map((r) => (featureIndex === 0 ? r.online_hours : r.esp_hz ?? r.spm ?? 0))
    .filter((v) => Number.isFinite(v));
  if (vals.length === 0) return null;
  return { min: Math.min(...vals), max: Math.max(...vals) };
}

function clampValues(method: MethodDef, values: Record<InputKey, number>): Record<InputKey, number> {
  const out = { ...values };
  for (const input of method.inputs) {
    const v = out[input.key];
    out[input.key] = Number.isFinite(v) ? Math.min(input.max, Math.max(input.min, v)) : input.min;
  }
  return out;
}

interface FactorEstimate {
  factor: number;
  confidence: Confidence;
  notes: SimNote[];
  waterNew: number | null;
  waterSaved: number | null;
}

function computeFactor(
  method: MethodDef,
  ctx: WellContext,
  v: Record<InputKey, number>,
  reg: RegressionFit | null,
  rows: DailyRecord[],
): FactorEstimate {
  const notes: SimNote[] = [];
  let confidence: Confidence = 'low';
  let factor = 1;
  let waterNew: number | null = null;
  let waterSaved: number | null = null;
  const { latest } = ctx;
  const unitOf = (key: InputKey): string => inputByKey(method, key)?.unit ?? '';

  switch (method.model) {
    case 'regression': {
      const { index, input, expectPositive } = method.feature as NonNullable<MethodDef['feature']>;
      const dead: SimNote = { key: 'basis_regression_dead', kind: 'warning', params: { n: reg?.n ?? 0 } };
      // A feature the history never varied cannot be measured by the model.
      if (!reg || reg.stds[index] < VAR_TOL || reg.beta[index + 1] === 0 || latest.bopd <= 0) {
        notes.push(dead);
        break;
      }
      const xRef = rowFeatures(latest);
      const qRef = predict(reg, xRef);
      if (qRef <= 0) {
        notes.push(dead);
        break;
      }
      const target = v[input];
      const qNew = predict(reg, xRef.map((x, i) => (i === index ? target : x)));
      factor = Math.max(0, qNew / qRef);
      notes.push({ key: 'basis_regression', kind: 'info', params: { r2: round(reg.r2, 3), n: reg.n } });
      confidence = reg.r2 >= 0.5 ? 'high' : reg.r2 >= 0.2 ? 'medium' : 'low';

      const range = historicalRange(rows, index);
      if (range && (target < range.min - 1e-9 || target > range.max + 1e-9)) {
        notes.push({
          key: 'extrapolation',
          kind: 'warning',
          params: { param: input, value: target, unit: unitOf(input), min: range.min, max: range.max },
        });
        confidence = downgrade(confidence);
      }
      const raised = target > xRef[index];
      const lowered = target < xRef[index];
      if (expectPositive && ((raised && factor < 1) || (lowered && factor > 1))) {
        notes.push({ key: 'counterintuitive', kind: 'critical', params: {} });
        confidence = 'low';
      }
      break;
    }

    case 'displacement': {
      const spmNow = latest.spm;
      const strokeNow = latest.stroke_length_m;
      if (!spmNow || !strokeNow) {
        notes.push({ key: 'missing_current', kind: 'warning', params: {} });
        break;
      }
      factor = (v.spm * v.stroke) / (spmNow * strokeNow);
      notes.push({ key: 'basis_displacement', kind: 'info', params: {} });
      if (factor > 1) notes.push({ key: 'upper_bound', kind: 'warning', params: {} });
      // Cross-check the SPM part against the historical model when it can measure it.
      if (reg && reg.stds[1] >= VAR_TOL && reg.beta[2] !== 0) {
        const xRef = rowFeatures(latest);
        const qRef = predict(reg, xRef);
        const qNew = predict(reg, xRef.map((x, i) => (i === 1 ? v.spm : x)));
        if (qRef > 0) {
          const regFactor = qNew / qRef;
          if (regFactor < factor - 0.01) {
            notes.push({ key: 'regression_lower', kind: 'warning', params: { pct: round((regFactor - 1) * 100, 1) } });
          }
        }
      }
      break;
    }

    case 'massbalance': {
      if (latest.bopd <= 0 || v.gross <= 0) {
        notes.push({ key: 'invalid_target', kind: 'warning', params: {} });
        break;
      }
      const oilNew = v.gross * (1 - v.wcTarget / 100);
      factor = oilNew / latest.bopd;
      waterNew = v.gross - oilNew;
      waterSaved = latest.bwpd - waterNew;
      notes.push({ key: 'basis_massbalance', kind: 'info', params: {} });
      confidence = 'medium';
      break;
    }

    case 'inflow': {
      // Steady-state radial flow: rate is proportional to 1 / (ln(re/rw) - 0.75 + S).
      const base = Math.log(v.re / v.rw) - 0.75;
      const after = base + v.skinAfter;
      if (after <= 0.05) {
        notes.push({ key: 'invalid_target', kind: 'warning', params: {} });
        break;
      }
      factor = (base + v.skinNow) / after;
      notes.push({ key: 'basis_inflow', kind: 'info', params: {} });
      break;
    }

    case 'assumption': {
      factor = 1 + v.upliftPct / 100;
      notes.push({ key: 'basis_assumption', kind: 'warning', params: {} });
      break;
    }
  }

  return { factor, confidence, notes, waterNew, waterSaved };
}

export function simulate(args: {
  well: Well;
  rows: DailyRecord[]; // this well's records, any order
  models?: WellModels;
  methodId: MethodId;
  values: Record<InputKey, number>;
  horizon: Horizon;
  economics?: Economics | null;
}): SimulationOutcome {
  const { well, models, methodId, horizon, economics } = args;
  const sorted = wellRows(well.id, args.rows);
  const ctx = wellContext(well, sorted);
  if (!ctx) return { ok: false, reason: 'NO_DATA', block: null };
  const method = methodById(methodId);
  const block = method.applies(ctx);
  if (block) return { ok: false, reason: 'NOT_APPLICABLE', block };

  const v = clampValues(method, args.values);
  const reg = models?.regression.ok ? models.regression.model : null;
  const arps = models?.arps.ok ? models.arps : null;

  // Baseline: the well's own decline, else its flat last-7-day average.
  let baseline: SimulationResult['baseline'];
  if (arps) {
    const startT = models?.arpsStartT ?? 0;
    baseline = {
      kind: 'arps',
      r2: arps.r2,
      n: arps.n,
      rates: Array.from({ length: horizon }, (_, i) => Math.max(0, arpsRate(arps.model, startT + i + 1))),
    };
  } else {
    const recent = sorted.slice(-7).map((r) => r.bopd);
    const mean7 = recent.reduce((a, b) => a + b, 0) / recent.length;
    baseline = { kind: 'flat', r2: null, n: recent.length, rates: Array.from({ length: horizon }, () => mean7) };
  }

  const est = computeFactor(method, ctx, v, reg, sorted);
  const factor = Math.max(0, est.factor);
  const notes = [...est.notes];
  const confidence = est.confidence;
  const uplift = factor - 1;
  if (Math.abs(uplift) < 0.001) notes.push({ key: 'no_effect', kind: 'info', params: {} });
  else if (uplift < 0) notes.push({ key: 'negative', kind: 'warning', params: {} });
  if (uplift > 0.5) notes.push({ key: 'aggressive', kind: 'warning', params: {} });
  if (ctx.historyDays < 30) notes.push({ key: 'history_short', kind: 'info', params: { n: ctx.historyDays } });
  notes.push({ key: 'uplift_constant', kind: 'info', params: {} });

  const rates = baseline.rates.map((q) => q * factor);
  const cumulative = { baseline: [] as number[], scenario: [] as number[], delta: [] as number[] };
  let cumBase = 0;
  let cumScen = 0;
  baseline.rates.forEach((q, i) => {
    cumBase += q;
    cumScen += rates[i];
    cumulative.baseline.push(cumBase);
    cumulative.scenario.push(cumScen);
    cumulative.delta.push(cumScen - cumBase);
  });

  const horizons: HorizonRow[] = HORIZONS.filter((h) => h <= horizon).map((days) => {
    const b = cumulative.baseline[days - 1];
    const s = cumulative.scenario[days - 1];
    return { days, baseline: b, scenario: s, delta: s - b, upliftPct: b > 0 ? ((s - b) / b) * 100 : null };
  });

  // Sensitivity: re-run the method with each input scaled by -10 % and +10 %.
  const factorWith = (vals: Record<InputKey, number>): number => computeFactor(method, ctx, vals, reg, sorted).factor;
  const sensitivity = method.inputs.map((input) => {
    const scaled = (k: number): number => {
      const next = { ...v };
      next[input.key] = Math.min(input.max, Math.max(input.min, v[input.key] * k));
      return factorWith(next);
    };
    return { key: input.key, low: (scaled(0.9) - 1) * 100, high: (scaled(1.1) - 1) * 100 };
  });

  let econ: SimulationResult['economics'] = null;
  if (economics && economics.oilPrice > 0 && economics.interventionCost > 0) {
    const deltaRevenue = cumulative.delta[horizon - 1] * economics.oilPrice;
    const hit = cumulative.delta.findIndex((delta) => delta * economics.oilPrice >= economics.interventionCost);
    const paybackDays = hit === -1 ? null : hit + 1;
    econ = { paybackDays, deltaRevenue };
    notes.push(
      paybackDays !== null
        ? { key: 'payback', kind: 'info', params: { days: paybackDays, price: economics.oilPrice } }
        : { key: 'no_payback', kind: 'warning', params: { days: horizon } },
    );
  }

  const extrapolated = notes.some((n) => n.key === 'extrapolation');
  const recommendation: Recommendation =
    uplift <= 0.001 ? 'none' : confidence === 'low' || extrapolated ? 'verify' : 'ok';

  return {
    ok: true,
    method,
    ctx,
    values: v,
    horizon,
    baseline,
    factor,
    rates,
    cumulative,
    horizons,
    confidence,
    notes,
    sensitivity,
    economics: econ,
    recommendation,
    waterNew: est.waterNew,
    waterSaved: est.waterSaved,
  };
}
