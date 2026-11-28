// Z-Score anomaly detection per well. Baseline comes from the same well's
// history (30-day rolling window). Flat history (sd = 0) never triggers an alert.

export type PressureMetric = 'thp' | 'cp' | 'pip';
export type PressureReadingInput = Partial<Record<PressureMetric, number>>;
export type PressureHistory = Record<PressureMetric, number[]>;

export interface Baseline {
  n: number;
  mean: number;
  sd: number;
}

export interface PressureReading extends Baseline {
  metric: PressureMetric;
  value: number;
  z: number;
}

export interface AnomalyOptions {
  minPoints: number; // minimum history before alerts arm
  zLimit: number; // project rule: 2
}

export function baseline(values: number[]): Baseline {
  const n = values.length;
  const m = values.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(values.reduce((acc, v) => acc + (v - m) ** 2, 0) / (n - 1)) : 0;
  return { n, mean: m, sd };
}

export const zScore = (x: number, base: Baseline): number =>
  base.sd > 0 ? (x - base.mean) / base.sd : 0;

const METRICS: PressureMetric[] = ['thp', 'cp', 'pip'];

export function detectAnomalies(
  current: PressureReadingInput,
  history: PressureHistory,
  options: Partial<AnomalyOptions> = {},
): { alerts: PressureReading[]; building: PressureMetric[] } {
  const { minPoints = 7, zLimit = 2 } = options;
  const alerts: PressureReading[] = [];
  const building: PressureMetric[] = [];
  for (const metric of METRICS) {
    const x = current[metric];
    if (x === undefined) continue;
    const values = history[metric].filter((v) => Number.isFinite(v));
    if (values.length < minPoints) {
      building.push(metric);
      continue;
    }
    const base = baseline(values);
    const z = zScore(x, base);
    if (Math.abs(z) > zLimit) {
      alerts.push({ metric, value: x, z, ...base });
    }
  }
  return { alerts, building };
}
