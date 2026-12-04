// Catalogue of production-enhancement methods offered by the Simulasi page.
// This file holds structure, limits and applicability rules only; every piece
// of user-facing text lives in the i18n dictionary under `simulation`.

import type { LiftType } from '../types';

export type MethodId =
  | 'esp_frequency'
  | 'ssp_pump'
  | 'downtime'
  | 'cycle'
  | 'water_shutoff'
  | 'stimulation'
  | 'gas_lift'
  | 'backpressure';

// How the uplift is estimated:
// - regression:   the well's own regression model answers a what-if question
// - displacement: pump displacement ratio (an upper bound)
// - massbalance:  oil rate from fluid total and target water cut
// - inflow:       steady-state radial inflow with a skin change
// - assumption:   an uplift typed in by the engineer
export type MethodModel = 'regression' | 'displacement' | 'massbalance' | 'inflow' | 'assumption';

export type BlockReason = 'espOnly' | 'sspOnly' | 'continuousOnly' | 'intermittentOnly' | 'highWcOnly';

export type InputKey =
  | 'hz'
  | 'spm'
  | 'stroke'
  | 'hours'
  | 'wcTarget'
  | 'gross'
  | 'skinNow'
  | 'skinAfter'
  | 're'
  | 'rw'
  | 'upliftPct';

export interface MethodInput {
  key: InputKey;
  unit: string;
  min: number;
  max: number;
  step: number;
}

export interface WellProfile {
  lift: LiftType;
  intermittent: boolean;
  highWaterCut: boolean;
}

export interface MethodDef {
  id: MethodId;
  model: MethodModel;
  inputs: MethodInput[];
  // null when the method suits the well, otherwise why it does not.
  applies: (p: WellProfile) => BlockReason | null;
  // Regression methods change one model feature:
  // index 0 = online hours, index 1 = ESP Hz or SSP strokes per minute.
  feature?: { index: 0 | 1; input: InputKey; expectPositive: boolean };
}

const espOnly = (p: WellProfile): BlockReason | null => (p.lift === 'esp' ? null : 'espOnly');
const sspOnly = (p: WellProfile): BlockReason | null => (p.lift === 'ssp' ? null : 'sspOnly');
const continuousOnly = (p: WellProfile): BlockReason | null => (p.intermittent ? 'continuousOnly' : null);
const intermittentOnly = (p: WellProfile): BlockReason | null => (p.intermittent ? null : 'intermittentOnly');
const highWcOnly = (p: WellProfile): BlockReason | null => (p.highWaterCut ? null : 'highWcOnly');

export const METHODS: MethodDef[] = [
  {
    id: 'esp_frequency',
    model: 'regression',
    applies: espOnly,
    feature: { index: 1, input: 'hz', expectPositive: true },
    inputs: [{ key: 'hz', unit: 'Hz', min: 20, max: 70, step: 0.5 }],
  },
  {
    id: 'ssp_pump',
    model: 'displacement',
    applies: sspOnly,
    inputs: [
      { key: 'spm', unit: 'SPM', min: 1, max: 20, step: 0.1 },
      { key: 'stroke', unit: 'm', min: 0.5, max: 4, step: 0.05 },
    ],
  },
  {
    id: 'downtime',
    model: 'regression',
    applies: continuousOnly,
    feature: { index: 0, input: 'hours', expectPositive: true },
    inputs: [{ key: 'hours', unit: 'jam', min: 0, max: 24, step: 0.5 }],
  },
  {
    id: 'cycle',
    model: 'regression',
    applies: intermittentOnly,
    // For an intermittent well a longer open time may lower the daily rate
    // (the well flows at a falling rate), so either direction is plausible.
    feature: { index: 0, input: 'hours', expectPositive: false },
    inputs: [{ key: 'hours', unit: 'jam', min: 0, max: 24, step: 0.5 }],
  },
  {
    id: 'water_shutoff',
    model: 'massbalance',
    applies: highWcOnly,
    inputs: [
      { key: 'wcTarget', unit: '%', min: 0, max: 99.9, step: 0.1 },
      { key: 'gross', unit: 'BFPD', min: 0, max: 50000, step: 1 },
    ],
  },
  {
    id: 'stimulation',
    model: 'inflow',
    applies: () => null,
    inputs: [
      { key: 'skinNow', unit: '', min: -5, max: 100, step: 0.5 },
      { key: 'skinAfter', unit: '', min: -5, max: 100, step: 0.5 },
      { key: 're', unit: 'm', min: 50, max: 2000, step: 10 },
      { key: 'rw', unit: 'm', min: 0.05, max: 0.5, step: 0.01 },
    ],
  },
  {
    id: 'gas_lift',
    model: 'assumption',
    applies: () => null,
    inputs: [{ key: 'upliftPct', unit: '%', min: -50, max: 200, step: 1 }],
  },
  {
    id: 'backpressure',
    model: 'assumption',
    applies: () => null,
    inputs: [{ key: 'upliftPct', unit: '%', min: -50, max: 200, step: 1 }],
  },
];

export const methodById = (id: MethodId): MethodDef =>
  METHODS.find((m) => m.id === id) ?? METHODS[0];

export const inputByKey = (method: MethodDef, key: InputKey): MethodInput | undefined =>
  method.inputs.find((i) => i.key === key);
