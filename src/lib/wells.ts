// Master data: well catalog defaults, depth classes, pressure (gauge) classes,
// artificial lift types and equipment. Icons live in components (SVG schematics).

import type { DepthClass, EquipmentKey, GaugeParam, LiftType, PressureClass, Well } from './types';
import { classifyDepth } from './calc/production';

export const DEFAULT_FLUID_GRADIENT = 0.098; // psi per meter, approx freshwater column

function makeWell(partial: Omit<Well, 'depth_class' | 'created_at'>): Well {
  return {
    ...partial,
    depth_class: classifyDepth(partial.depth_m),
    created_at: '2026-11-25T00:00:00.000Z',
  };
}

// Seed wells from the 25 Nov 2026 field report. Coordinates are approximate
// village-level positions; the operator can correct them in Edit Well.
export const seedWells: Well[] = [
  makeWell({
    id: 'WSI-01',
    location: 'Desa Banjarejo, Blora',
    latitude: -6.8692,
    longitude: 111.3481,
    depth_m: 650,
    lift_type: 'esp',
    pump_depth_m: 600,
    fluid_gradient_psi_per_m: DEFAULT_FLUID_GRADIENT,
    equipment: ['tubing', 'wellhead', 'gauge', 'vsd', 'flowmeter', 'sonolog'],
    gauge_classes: { thp: 'low', cp: 'low', pip: 'medium', pdp: 'medium', flowline: 'low' },
  }),
  makeWell({
    id: 'CAL-01',
    location: 'Desa Ngraho, Cepu',
    latitude: -7.1686,
    longitude: 111.5853,
    depth_m: 650,
    // SSP (ESP) installed at CAL-01 on 16 Juli 2026 per the monitoring
    // workbooks (intake at 457.93 m); before that the well flowed naturally.
    lift_type: 'ssp',
    pump_depth_m: 457.93,
    fluid_gradient_psi_per_m: DEFAULT_FLUID_GRADIENT,
    equipment: ['tubing', 'wellhead', 'gauge', 'vsd', 'flowmeter', 'sonolog'],
    gauge_classes: { thp: 'low', cp: 'low', pip: 'low', pdp: 'low', flowline: 'low' },
  }),
];

export const DEPTH_CLASSES: { key: DepthClass; minM: number; maxM: number | null }[] = [
  { key: 'shallow', minM: 0, maxM: 800 },
  { key: 'intermediate', minM: 800, maxM: 2000 },
  { key: 'deep', minM: 2000, maxM: 3500 },
  { key: 'ultra_deep', minM: 3500, maxM: null },
];

export const PRESSURE_CLASSES: PressureClass[] = ['low', 'medium', 'high', 'ultra_high'];

export const GAUGE_PARAMS: GaugeParam[] = ['thp', 'cp', 'pip', 'pdp', 'flowline'];

// Quick presets per gauge parameter (Psi). Presets within the parameter's
// default category come first so operators reach the common values in one click.
export const GAUGE_PRESETS: Record<GaugeParam, number[]> = {
  thp: [0, 9, 20, 50, 100, 500],
  cp: [0, 10, 20, 50, 100, 500],
  pip: [50, 100, 236, 300, 400, 500],
  pdp: [50, 100, 236, 300, 500, 800],
  flowline: [0, 10, 25, 50, 100, 500],
};

export const SLIDER_MAX: Record<GaugeParam, number> = {
  thp: 1000,
  cp: 1000,
  pip: 1500,
  pdp: 1500,
  flowline: 1000,
};

export const LIFT_TYPES: LiftType[] = ['esp', 'ssp', 'nf'];

export const EQUIPMENT_KEYS: EquipmentKey[] = [
  'tubing',
  'rig',
  'wellhead',
  'gauge',
  'vsd',
  'flowmeter',
  'sonolog',
];

export const SHIFTS = ['pagi', 'siang', 'sore', 'malam'] as const;
export const WEATHERS = ['cerah', 'berawan', 'hujan_ringan', 'hujan_lebat'] as const;
export const WELL_STATUSES = ['production', 'injection', 'suspended', 'abandoned'] as const;
export const OPERATION_MODES = ['normal', 'rocking', 'open_shut'] as const;

// Weather encoded as ordinal intensity for the regression feature.
export const WEATHER_INTENSITY: Record<string, number> = {
  cerah: 0,
  berawan: 1,
  hujan_ringan: 2,
  hujan_lebat: 3,
};

export function emptyGaugeClasses(): Record<GaugeParam, PressureClass> {
  return { thp: 'low', cp: 'low', pip: 'medium', pdp: 'medium', flowline: 'low' };
}
