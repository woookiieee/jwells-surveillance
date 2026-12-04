// History analysis: latest-vs-previous deltas, interactive control loop,
// rule-based problem identification with recommendations, Z-Score anomalies.

import { useMemo } from 'react';
import { ControlLoop } from '../components/ControlLoop';
import { PageHeader } from '../components/PageHeader';
import { WellSwitch } from '../components/WellSwitch';
import { PageLegend } from '../components/PageLegend';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useAppData } from '../lib/AppDataContext';
import { useI18n, t } from '../lib/i18n';
import { deltaVsPrevious, waterCut, pipDisplayPsi, lastKnownPip } from '../lib/calc/production';
import { anomalyBuildingMetrics } from '../lib/alerts/rules';

export function AnalysisPage() {
  const { snapshot, selectedWell, alertsFor } = useAppData();
  const { d, fmtNum, fmtDate } = useI18n();

  const rows = useMemo(
    () =>
      snapshot && selectedWell
        ? snapshot.daily.filter((r) => r.well_id === selectedWell.id).sort((a, b) => a.date.localeCompare(b.date))
        : [],
    [snapshot, selectedWell],
  );
  const latest = rows[rows.length - 1] ?? null;
  const prev = rows.length > 1 ? rows[rows.length - 2] : null;
  const alerts = selectedWell ? alertsFor(selectedWell.id) : [];
  const building = useMemo(() => anomalyBuildingMetrics(rows), [rows]);

  const deltaRows = useMemo(() => {
    if (!latest) return [];
    const mk = (label: string, latestV: number, prevV: number | null) => {
      const dl = deltaVsPrevious(latestV, prevV);
      return {
        label,
        latest: fmtNum(latestV, 2),
        prev: prevV !== null ? fmtNum(prevV, 2) : d.dashboard.noPrev,
        delta: prevV !== null ? `${dl.abs >= 0 ? '+' : ''}${fmtNum(dl.abs, 2)}${dl.pct !== null ? ` (${dl.pct >= 0 ? '+' : ''}${fmtNum(dl.pct, 1)}%)` : ''}` : '—',
      };
    };
    // PIP: measured average, else the sonolog estimate (tagged), else the
    // last measured value with its date — never a fake 0 or blank confusion.
    const pipLatest =
      selectedWell
        ? pipDisplayPsi(latest.pip_avg_psi, selectedWell.pump_depth_m, latest.wfl_m, selectedWell.fluid_gradient_psi_per_m)
        : null;
    const pipPrev =
      selectedWell && prev
        ? pipDisplayPsi(prev.pip_avg_psi, selectedWell.pump_depth_m, prev.wfl_m, selectedWell.fluid_gradient_psi_per_m)
        : null;
    const pipLK = pipLatest?.value === null ? lastKnownPip(rows) : null;
    const pipCell = (v: { value: number | null } | null, lk: { value: number; date: string } | null): string => {
      if (v && v.value !== null) return fmtNum(v.value, 2);
      if (lk) return `${fmtNum(lk.value, 2)} · ${fmtDate(lk.date)}`;
      return d.common.na;
    };
    return [
      mk('BOPD', latest.bopd, prev?.bopd ?? null),
      mk('Water Cut (%)', waterCut(latest.bopd, latest.bwpd), prev ? waterCut(prev.bopd, prev.bwpd) : null),
      mk('THP (Psi)', latest.thp_psi, prev?.thp_psi ?? null),
      mk('CP (Psi)', latest.cp_psi, prev?.cp_psi ?? null),
      {
        label: `PIP (Psi)${pipLatest?.estimated ? ' · est' : ''}`,
        latest: pipCell(pipLatest, pipLK),
        prev: pipCell(pipPrev, null),
        delta:
          pipLatest?.value != null && pipPrev?.value != null
            ? (() => {
                const dl = deltaVsPrevious(pipLatest.value, pipPrev.value);
                return `${dl.abs >= 0 ? '+' : ''}${fmtNum(dl.abs, 2)}${dl.pct !== null ? ` (${dl.pct >= 0 ? '+' : ''}${fmtNum(dl.pct, 1)}%)` : ''}`;
              })()
            : '—',
      },
    ];
  }, [latest, prev, rows, selectedWell, d, fmtNum, fmtDate]);

  if (!latest) {
    return <div className="panel p-8 text-center text-sm text-slate-500 dark:text-slate-400">{d.dashboard.emptyData}</div>;
  }

  return (
    <div className="space-y-4 rise-list">
      <PageHeader
        title={d.analysis.title}
        subtitle={latest ? `${fmtDate(latest.date)} · ${latest.hour} · ${selectedWell?.id}` : undefined}
        right={<WellSwitch />}
      />

      <PageLegend page="analysis" />

      <section className="panel p-4" aria-label={d.dashboard.deltasTitle}>
        <h2 className="text-sm font-bold">{d.dashboard.deltasTitle}</h2>
        <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">{d.dashboard.deltasSubtitle}</p>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <th className="py-1.5">{d.dashboard.colParam}</th>
              <th className="py-1.5 text-right">{d.dashboard.colLatest}</th>
              <th className="py-1.5 text-right">{d.dashboard.colPrev}</th>
              <th className="py-1.5 text-right">{d.dashboard.colDelta}</th>
            </tr>
          </thead>
          <tbody>
            {deltaRows.map((r) => (
              <tr key={r.label} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1.5 font-medium">{r.label}</td>
                <td className="num py-1.5 text-right">{r.latest}</td>
                <td className="num py-1.5 text-right text-slate-500 dark:text-slate-400">{r.prev}</td>
                <td className="num py-1.5 text-right font-bold">{r.delta}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel p-4" aria-label={d.analysis.controlLoop}>
        <h2 className="text-sm font-bold">{d.analysis.controlLoop}</h2>
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">{d.analysis.controlLoopDesc}</p>
        <ControlLoop well={selectedWell!} latest={latest} rows={rows} />
      </section>

      <section className="panel p-4" aria-label={d.analysis.rulesTitle}>
        <h2 className="text-sm font-bold">{d.analysis.rulesTitle}</h2>
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">{d.analysis.rulesSubtitle}</p>
        <ul className="space-y-2">
          {alerts.length === 0 && <li className="text-sm text-slate-500 dark:text-slate-400">{d.analysis.allNormal}</li>}
          {alerts.map((a, i) => (
            <li key={`${a.code}-${i}`} className="rounded border border-slate-200 p-3 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold">
                  {d.analysis[`rule_${a.code}` as keyof typeof d.analysis] as string}
                </span>
                <StatusBadge level={a.level} small />
              </div>
              <p className="mt-1 text-sm">
                {t(
                  d.analysis[`rule_${a.code}_msg` as keyof typeof d.analysis] as string,
                  Object.fromEntries(Object.entries(a.params).map(([k, v]) => [k, v])) as Record<string, string | number>,
                )}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {d.analysis[`rule_${a.code}_rec` as keyof typeof d.analysis] as string}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel p-4" aria-label={d.analysis.zscoreTitle}>
        <h2 className="text-sm font-bold">{d.analysis.zscoreTitle}</h2>
        <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">{d.analysis.zscoreDesc}</p>
        <ul className="space-y-1.5 text-sm">
          {alerts
            .filter((a) => a.code === 'pressure_deviation')
            .map((a, i) => (
              <li key={i} className="flex items-center justify-between gap-2">
                <span className="num">
                  {t(d.analysis.zscoreValue, {
                    metric: String(a.params.metric),
                    value: fmtNum(Number(a.params.to), 1),
                    z: String(a.params.z),
                  })}
                  {' · '}
                  {t(d.analysis.rule_pressure_deviation_msg, {
                    metric: String(a.params.metric),
                    well: String(a.params.well),
                    z: String(a.params.z),
                    from: String(a.params.from),
                    to: String(a.params.to),
                  })}
                </span>
                <StatusBadge level={a.level} small />
              </li>
            ))}
          {building
            .filter((m) => (m === 'pip' ? selectedWell?.lift_type === 'esp' : true))
            .map((m) => (
              <li key={m} className="text-xs text-slate-500 dark:text-slate-400">
                {t(d.analysis.baselineBuilding, { metric: m.toUpperCase(), well: selectedWell?.id ?? '', n: rows.length, min: 7 })}
              </li>
            ))}
          {alerts.filter((a) => a.code === 'pressure_deviation').length === 0 && building.length === 0 && (
            <li className="text-sm text-slate-500 dark:text-slate-400">{d.analysis.allNormal}</li>
          )}
        </ul>
      </section>

      <p className="text-xs text-slate-400">
        {fmtDate(latest.date)} · {latest.hour} · {selectedWell?.id}
      </p>
    </div>
  );
}
