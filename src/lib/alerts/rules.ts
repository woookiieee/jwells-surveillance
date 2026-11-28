// Identify Problem & Alert Control: rule-based detection + Z-Score anomaly
// detection on PSI & Flow. Recommendations are bilingual keys in the i18n
// dictionary (analysis.rule_*). Status levels: normal / warning / critical.

import type { DailyRecord, Well, WellAlert } from '../types';
import { deltaVsPrevious, exceedsGaugeClass, waterCut } from '../calc/production';
import { detectAnomalies, type PressureMetric } from '../ml/anomaly';

const HIGH_WC_LIMIT = 95;
const CP_THAP_RATIO = 0.8;
const CP_SPIKE_PSI = 5;
const ESP_RUNTIME_MIN = 20;
const PIP_DROP_PSI = 10;
const THP_DROP_PCT = 30;
const ZSCORE_WINDOW = 30;
const ZSCORE_MIN_POINTS = 7;
const ZSCORE_LIMIT = 2;

export function evaluateAlerts(well: Well, records: DailyRecord[]): WellAlert[] {
  const sorted = [...records].sort((a, b) => (a.date < b.date ? -1 : 1));
  const latest = sorted[sorted.length - 1];
  const alerts: WellAlert[] = [];
  if (!latest) return alerts;

  const prev = sorted.length > 1 ? sorted[sorted.length - 2] : null;
  const wc = waterCut(latest.bopd, latest.bwpd);

  // 1. High Water Cut (>95%, e.g. WSI-01)
  if (wc > HIGH_WC_LIMIT && latest.status === 'production') {
    alerts.push({
      code: 'high_water_cut',
      well_id: well.id,
      level: 'warning',
      date: latest.date,
      params: { wc: wc.toFixed(1), well: well.id },
    });
  }

  // 2. Gas Lock / Pump Off: drastic PIP drop & THP drop
  const pipDeltaDay =
    prev && latest.pip_last_psi !== null && prev.pip_last_psi !== null
      ? latest.pip_last_psi - prev.pip_last_psi
      : prev && latest.pip_avg_psi !== null && prev.pip_avg_psi !== null
        ? latest.pip_avg_psi - prev.pip_avg_psi
        : null;
  const thpDelta = prev ? deltaVsPrevious(latest.thp_psi, prev.thp_psi) : null;
  const pipAvgDelta =
    prev && latest.pip_avg_psi !== null && prev.pip_avg_psi !== null
      ? deltaVsPrevious(latest.pip_avg_psi, prev.pip_avg_psi)
      : null;
  const pipDropped = pipDeltaDay !== null && pipDeltaDay < -PIP_DROP_PSI;
  const thpDropped =
    prev !== null &&
    thpDelta !== null &&
    prev.thp_psi > 0 &&
    thpDelta.pct !== null &&
    thpDelta.pct < -THP_DROP_PCT;
  if (pipDropped && thpDropped && well.lift_type === 'esp') {
    alerts.push({
      code: 'gas_lock',
      well_id: well.id,
      level: 'critical',
      date: latest.date,
      params: {
        pipDelta: pipDeltaDay !== null ? pipDeltaDay.toFixed(1) : String(pipAvgDelta?.abs.toFixed(1) ?? 0),
        thpDelta: thpDelta?.abs.toFixed(1) ?? '0',
        well: well.id,
      },
    });
  }

  // 3. Tubing Leak / Casing Communication: CP rising sharply toward (or past)
  // THP. A steady CP above a low THP is normal ESP annulus behavior, so the
  // rule needs a spike or an approach from below, not just a ratio.
  const cpSpike = prev ? latest.cp_psi - prev.cp_psi : 0;
  const cpApproachingFromBelow =
    latest.thp_psi > 0 &&
    latest.cp_psi >= latest.thp_psi * CP_THAP_RATIO &&
    latest.cp_psi < latest.thp_psi;
  const cpJumpedToThp =
    latest.thp_psi > 0 &&
    latest.cp_psi >= latest.thp_psi * CP_THAP_RATIO &&
    cpSpike > CP_SPIKE_PSI;
  if (cpApproachingFromBelow || cpJumpedToThp) {
    alerts.push({
      code: 'tubing_leak',
      well_id: well.id,
      level: 'warning',
      date: latest.date,
      params: { cp: latest.cp_psi.toFixed(0), thp: latest.thp_psi.toFixed(0), well: well.id },
    });
  }

  // 4. High Backpressure: THP above the selected gauge class limit
  const gaugeClass = well.gauge_classes.thp;
  if (exceedsGaugeClass(latest.thp_psi, gaugeClass)) {
    const maxPsi = gaugeClass === 'low' ? 50 : gaugeClass === 'medium' ? 500 : 2000;
    alerts.push({
      code: 'high_backpressure',
      well_id: well.id,
      level: 'warning',
      date: latest.date,
      params: { thp: latest.thp_psi.toFixed(0), max: maxPsi, well: well.id },
    });
  }

  // 5. Intermittent Build-up Optimal (e.g. CAL-01 at 0 Psi after shut-in)
  if (
    latest.op_mode === 'open_shut' &&
    latest.thp_psi === 0 &&
    latest.status === 'production' &&
    latest.online_hours > 0
  ) {
    alerts.push({
      code: 'buildup_optimal',
      well_id: well.id,
      level: 'normal',
      date: latest.date,
      params: { thp: latest.thp_psi.toFixed(0), well: well.id },
    });
  }

  // 6. Low ESP runtime on a continuous well
  if (well.lift_type === 'esp' && latest.online_hours < ESP_RUNTIME_MIN && latest.status === 'production') {
    alerts.push({
      code: 'low_runtime_esp',
      well_id: well.id,
      level: 'warning',
      date: latest.date,
      params: { hours: latest.online_hours.toFixed(0), well: well.id },
    });
  }

  // 7. Z-Score anomalies vs the same well's 30-day history
  const historyWindow = sorted.slice(-ZSCORE_WINDOW - 1, -1);
  const history = (metric: PressureMetric): number[] => {
    if (metric === 'pip') {
      return historyWindow.map((r) => r.pip_avg_psi).filter((v): v is number => v !== null);
    }
    return historyWindow.map((r) => (metric === 'thp' ? r.thp_psi : r.cp_psi));
  };
  const current = {
    thp: latest.thp_psi,
    cp: latest.cp_psi,
    ...(latest.pip_avg_psi !== null ? { pip: latest.pip_avg_psi } : {}),
  };
  const { alerts: anomalies, building } = detectAnomalies(current, {
    thp: history('thp'),
    cp: history('cp'),
    pip: history('pip'),
  }, { minPoints: ZSCORE_MIN_POINTS, zLimit: ZSCORE_LIMIT });

  for (const a of anomalies) {
    alerts.push({
      code: 'pressure_deviation',
      well_id: well.id,
      level: Math.abs(a.z) > ZSCORE_LIMIT + 1 ? 'critical' : 'warning',
      date: latest.date,
      params: {
        metric: a.metric.toUpperCase(),
        well: well.id,
        z: a.z.toFixed(1),
        from: a.mean.toFixed(0),
        to: a.value.toFixed(0),
      },
    });
  }
  void building; // surfaced separately by the UI via anomalyStatus()

  return alerts;
}

export function anomalyBuildingMetrics(records: DailyRecord[]): PressureMetric[] {
  const sorted = [...records].sort((a, b) => (a.date < b.date ? -1 : 1));
  if (sorted.length === 0) return [];
  const window = sorted.slice(-ZSCORE_WINDOW - 1, -1);
  const building: PressureMetric[] = [];
  if (window.filter((r) => r.thp_psi !== null).length < ZSCORE_MIN_POINTS) building.push('thp');
  if (window.filter((r) => r.cp_psi !== null).length < ZSCORE_MIN_POINTS) building.push('cp');
  if (window.filter((r) => r.pip_avg_psi !== null).length < ZSCORE_MIN_POINTS) building.push('pip');
  return building;
}

export function worstLevel(alerts: WellAlert[]): 'normal' | 'warning' | 'critical' {
  if (alerts.some((a) => a.level === 'critical')) return 'critical';
  if (alerts.some((a) => a.level === 'warning')) return 'warning';
  return 'normal';
}
