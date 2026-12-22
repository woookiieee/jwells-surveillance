// Home dashboard, two views (user feedback):
//  - Harian: KPI cards summed across the checked wells (pressures averaged),
//    split oil/water trend charts, scope-summed latest-vs-previous deltas,
//    alert summary, forecast preview (active well), stock summary.
//  - Periodik: the dynamic monthly/yearly management report, aggregated over
//    the same checked scope, straight from the database.

import { useState } from 'react';
import { motion } from 'motion/react';
import { useReducedMotion } from 'motion/react';
import { useMemo } from 'react';
import Counter from '../components/reactbits/Counter';
import SpotlightCard from '../components/reactbits/SpotlightCard';
import { PageHeader } from '../components/PageHeader';
import { WellSwitch } from '../components/WellSwitch';
import { PageLegend } from '../components/PageLegend';
import { PeriodicReport } from '../components/PeriodicReport';
import { CHART_COLORS, TrendChart, type TrendPoint } from '../components/charts/TrendChart';
import {
  CartesianGrid,
  Legend as RLegend,
  Line as RLine,
  LineChart as RLineChart,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis as RXAxis,
  YAxis as RYAxis,
} from 'recharts';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useAppData } from '../lib/AppDataContext';
import { useI18n, t } from '../lib/i18n';
import { useTheme } from '../lib/theme';
import { deltaVsPrevious, waterCut, lastKnownPip } from '../lib/calc/production';
import type { DailyRecord } from '../lib/types';
import { forecastArps } from '../lib/ml/arps';
import { projectRegression } from '../lib/ml/train';

// One color per well in the scope charts.
const WELL_COLORS = ['#f59e0b', '#38bdf8', '#a78bfa', '#34d399', '#f472b6', '#fb7185', '#60a5fa'];

interface ScopeDaySum {
  bopd: number;
  bwpd: number;
  gross: number;
  wc: number;
  hours: number;
  thpAvg: number;
  cpAvg: number;
  pipAvg: number | null;
}

export function DashboardPage({ onNavigate }: { onNavigate: (page: string) => void }) {
  const { snapshot, selectedWell, wells, checkedWellIds, models, retraining, alertsFor } = useAppData();
  const { d, fmtNum, fmtDate } = useI18n();
  const { theme } = useTheme();
  const reduce = useReducedMotion();
  const [view, setView] = useState<'daily' | 'periodic'>('daily');

  const wellRows = useMemo<DailyRecord[]>(
    () =>
      snapshot && selectedWell
        ? snapshot.daily.filter((r) => r.well_id === selectedWell.id).sort((a, b) => a.date.localeCompare(b.date))
        : [],
    [snapshot, selectedWell],
  );
  const model = selectedWell ? models[selectedWell.id] : undefined;

  // Scope: wells checked in the Well Scope dropdown. The KPI cards and the
  // delta table SUM every checked well (pressures averaged), per feedback:
  // "saat keduanya diceklis, data sumur ter-sum up".
  const scopeWells = useMemo(() => wells.filter((w) => checkedWellIds.includes(w.id)), [wells, checkedWellIds]);
  const scopeRows = useMemo(
    () => (snapshot?.daily ?? []).filter((r) => checkedWellIds.includes(r.well_id)),
    [snapshot, checkedWellIds],
  );
  const scopeDates = useMemo(
    () => Array.from(new Set(scopeRows.map((r) => r.date))).sort(),
    [scopeRows],
  );

  const scopeDaySum = useMemo(() => {
    return (date: string): ScopeDaySum => {
      const rows = scopeRows.filter((r) => r.date === date);
      const s = rows.reduce(
        (acc, r) => ({
          bopd: acc.bopd + r.bopd,
          bwpd: acc.bwpd + r.bwpd,
          hours: acc.hours + r.online_hours,
          thp: acc.thp + r.thp_psi,
          cp: acc.cp + r.cp_psi,
          pipSum: acc.pipSum + (r.pip_avg_psi ?? 0),
          pipN: acc.pipN + (r.pip_avg_psi !== null ? 1 : 0),
          n: acc.n + 1,
        }),
        { bopd: 0, bwpd: 0, hours: 0, thp: 0, cp: 0, pipSum: 0, pipN: 0, n: 0 },
      );
      const gross = s.bopd + s.bwpd;
      return {
        bopd: s.bopd,
        bwpd: s.bwpd,
        hours: s.hours,
        thpAvg: s.n ? s.thp / s.n : 0,
        cpAvg: s.n ? s.cp / s.n : 0,
        pipAvg: s.pipN ? s.pipSum / s.pipN : null,
        wc: gross > 0 ? (s.bwpd / gross) * 100 : 0,
        gross,
      };
    };
  }, [scopeRows]);

  const latestDate = scopeDates.at(-1) ?? null;
  const prevDate = scopeDates.length > 1 ? scopeDates.at(-2) : null;
  const latestSum = latestDate ? scopeDaySum(latestDate) : null;
  const prevSum = prevDate ? scopeDaySum(prevDate) : null;
  const latestHour = latestDate
    ? (scopeRows.find((r) => r.date === latestDate)?.hour ?? '')
    : '';

  // Combined oil+water trend (user feedback): one chart, oil on the left
  // axis, water plotted on a right axis with a x10 multiplier so both are
  // readable. One solid line (oil) + one dashed line (water x10) per well.
  const { oilWaterPoints, oilSeries, waterSeries } = useMemo(() => {
    const ids = new Set(scopeWells.map((w) => w.id));
    const dates = new Set<string>();
    const byKey = new Map<string, DailyRecord>();
    (snapshot?.daily ?? []).forEach((r) => {
      if (!ids.has(r.well_id)) return;
      dates.add(r.date);
      byKey.set(`${r.date}|${r.well_id}`, r);
    });
    const sortedDates = Array.from(dates).sort();
    // FLAT keys: recharts reads dataKey from the top-level point object.
    const points = sortedDates.map((date) => ({
      date,
      ...Object.fromEntries(
        scopeWells.flatMap((w) => {
          const row = byKey.get(`${date}|${w.id}`);
          return [
            [`oil-${w.id}`, row ? row.bopd : null],
            [`water-${w.id}`, row ? Math.round(row.bwpd * 10 * 100) / 100 : null],
          ];
        }),
      ),
    }));
    // Distinct color per LINE (user feedback: 4 lines = 4 colors): oil takes
    // the first palette block, water the next block, so oil/water pairs no
    // longer share a color and every line is distinguishable at a glance.
    const oilSeries = scopeWells.map((w, i) => ({
      key: `oil-${w.id}`,
      label: `${w.id} minyak`,
      color: WELL_COLORS[i % WELL_COLORS.length],
    }));
    const waterSeries = scopeWells.map((w, i) => ({
      key: `water-${w.id}`,
      label: `${w.id} air x10`,
      color: WELL_COLORS[(i + scopeWells.length) % WELL_COLORS.length],
    }));
    return { oilWaterPoints: points, oilSeries, waterSeries };
  }, [snapshot, scopeWells]);

  const pressurePoints = useMemo<TrendPoint[]>(
    () =>
      wellRows.map((r) => ({
        date: r.date,
        values: { thp: r.thp_psi, cp: r.cp_psi, pip: r.pip_avg_psi },
      })),
    [wellRows],
  );
  const wcPoints = useMemo<TrendPoint[]>(
    () => wellRows.map((r) => ({ date: r.date, values: { wc: waterCut(r.bopd, r.bwpd) } })),
    [wellRows],
  );

  // Every checked well is active (user feedback): the alert status merges the
  // whole scope, so Normal/Warning always reflects all checked wells.
  const alerts = useMemo(
    () =>
      checkedWellIds.flatMap((id) =>
        alertsFor(id).map((a) => ({ ...a, well: id })),
      ),
    [checkedWellIds, alertsFor],
  );
  const worst = alerts.some((a) => a.level === 'critical')
    ? 'critical'
    : alerts.some((a) => a.level === 'warning')
      ? 'warning'
      : 'normal';

  // KPI cards summed across the checked scope (pressures averaged).
  const kpiItems = latestSum
    ? [
        { key: 'oil', label: d.dashboard.kpiOil, value: latestSum.bopd, decimals: 2, color: CHART_COLORS.bopd },
        { key: 'water', label: d.dashboard.kpiWater, value: latestSum.bwpd, decimals: 1, color: CHART_COLORS.bwpd },
        { key: 'gross', label: d.dashboard.kpiGross, value: latestSum.gross, decimals: 1, color: CHART_COLORS.bfpd },
        { key: 'wc', label: d.dashboard.kpiWc, value: latestSum.wc, decimals: 1, color: CHART_COLORS.wc },
        { key: 'runtime', label: d.dashboard.kpiRuntime, value: latestSum.hours, decimals: 1, color: '#64748b' },
        { key: 'thp', label: d.dashboard.kpiThp, value: latestSum.thpAvg, decimals: 0, color: CHART_COLORS.thp },
      ]
    : [];

  const deltaRows = useMemo(() => {
    if (!latestSum) return [];
    const mk = (label: string, latestV: number | null, prevV: number | null) => {
      if (latestV === null) {
        return { label, latest: d.common.na, prev: prevV !== null ? fmtNum(prevV, 2) : d.common.na, delta: '—', up: true };
      }
      const dl = deltaVsPrevious(latestV, prevV);
      return {
        label,
        latest: fmtNum(latestV, 2),
        prev: prevV !== null ? fmtNum(prevV, 2) : d.dashboard.noPrev,
        delta:
          prevV !== null
            ? `${dl.abs >= 0 ? '+' : ''}${fmtNum(dl.abs, 2)}${dl.pct !== null ? ` (${dl.pct >= 0 ? '+' : ''}${fmtNum(dl.pct, 1)}%)` : ''}`
            : '—',
        up: dl.abs >= 0,
      };
    };
    // Rates sum across the scope; pressures average (you cannot add Psi).
    const rowsAsc = [...scopeRows].sort((a, b) => a.date.localeCompare(b.date));
    const pipLK = lastKnownPip(rowsAsc);
    const pipLatestVal = latestSum.pipAvg ?? pipLK?.value ?? null;
    const pipPrevVal = prevSum?.pipAvg ?? null;
    return [
      mk('BOPD', latestSum.bopd, prevSum?.bopd ?? null),
      mk(d.dashboard.kpiWc, latestSum.wc, prevSum?.wc ?? null),
      mk('THP (Psi, rata-rata)', latestSum.thpAvg, prevSum?.thpAvg ?? null),
      mk('CP (Psi, rata-rata)', latestSum.cpAvg, prevSum?.cpAvg ?? null),
      mk('PIP (Psi)', pipLatestVal, pipPrevVal),
    ];
  }, [latestSum, prevSum, scopeRows, d, fmtNum]);

  // Last measured PIP across the whole scope (rows ascending): shown under
  // the delta table so "PIP tidak ada" always has a readable answer.
  const pipLastKnown = useMemo(() => lastKnownPip([...scopeRows].sort((a, b) => a.date.localeCompare(b.date))), [scopeRows]);

  const forecast7 = useMemo(() => {
    if (!model?.arps.ok || !wellRows.length) return null;
    const f = forecastArps(model.arps.model, 30, model.arpsStartT);
    return { d7: f[7]?.q ?? null, d30: f[30]?.q ?? null };
  }, [model, wellRows.length]);

  const regForecast = useMemo(() => {
    if (!model?.regression.ok || !wellRows.length) return null;
    const f = projectRegression(model, wellRows[wellRows.length - 1], 30);
    return { d7: f[7]?.q ?? null, d30: f[30]?.q ?? null };
  }, [model, wellRows.length]);

  const lastKbe = snapshot?.kbe[snapshot.kbe.length - 1] ?? null;
  const lastMos = snapshot?.mos[snapshot.mos.length - 1] ?? null;
  const lastCpa = snapshot?.cpa[snapshot.cpa.length - 1] ?? null;

  if ((!latestSum || !selectedWell) && !retraining) {
    // Keep the header (with the Well Scope dropdown) mounted even when the
    // scope is empty, so the user can check a well again right here.
    const scopeEmpty = wells.length > 0 && checkedWellIds.length === 0;
    return (
      <div className="space-y-4">
        <PageHeader
          title={d.dashboard.title}
          right={
            <>
              {retraining && <span className="text-xs opacity-70">{d.states.retraining}</span>}
              <StatusBadge level="normal" small />
              <WellSwitch />
            </>
          }
        />
        <PageLegend page="dashboard" />
        <div className="panel p-8 text-center">
          {scopeEmpty ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">{d.dashboard.scopeEmpty}</p>
          ) : (
            <>
              <p className="text-sm text-slate-500 dark:text-slate-400">{d.dashboard.emptyData}</p>
              <button type="button" className="btn-primary mt-4" onClick={() => onNavigate('entry')}>
                {d.dashboard.goEntry}
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 rise-list">
      <PageHeader
        title={d.dashboard.title}
        subtitle={
          latestDate
            ? `${t(d.dashboard.scopeNote, { wells: scopeWells.map((w) => w.id).join(', ') || '—' })} · ${t(d.dashboard.lastUpdated, { date: fmtDate(latestDate), hour: latestHour })} · ${t(d.dashboard.records, { count: scopeDates.length })}`
            : undefined
        }
        right={
          <>
            {retraining && <span className="text-xs opacity-70">{d.states.retraining}</span>}
            <StatusBadge level={worst} small />
            <WellSwitch />
          </>
        }
      />

      <PageLegend page="dashboard" />

      {/* Harian / Periodik view toggle (user feedback: merge into the main
          dashboard so management reporting is discoverable) */}
      <div className="flex gap-1.5" role="tablist" aria-label={d.dashboard.title}>
        {(['daily', 'periodic'] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => setView(v)}
            className={`min-h-[40px] rounded-full px-4 text-sm font-bold transition ${
              view === v
                ? 'bg-ink text-bone dark:bg-bone dark:text-ink'
                : 'border border-slate-300 text-slate-600 hover:border-slate-400 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            {v === 'daily' ? d.dashboard.viewDaily : d.dashboard.viewPeriodic}
          </button>
        ))}
      </div>

      {view === 'periodic' ? (
        <PeriodicReport />
      ) : (
        <>
          {/* KPI cards summed across the checked scope */}
          {scopeWells.length > 1 && (
            <p className="text-[11px] text-slate-400">{d.dashboard.scopeAgg}</p>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {kpiItems.map((k, i) => (
              <motion.div
                key={k.key}
                initial={reduce ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: 'easeOut', delay: i * 0.04 }}
              >
                <SpotlightCard
                  className="rounded-card border border-slate-200 bg-panel-light p-3 dark:border-slate-800 dark:bg-panel-dark"
                  spotlightColor="rgba(245,158,11,0.18)"
                  theme={theme}
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{k.label}</p>
                  <Counter
                    value={k.value}
                    decimals={k.decimals}
                    intro={false}
                    fontSize={22}
                    fontWeight={800}
                    tabular
                    textColor={k.color}
                    className="num mt-1"
                  />
                </SpotlightCard>
              </motion.div>
            ))}
          </div>

          {/* Trends: oil + water in ONE chart (user feedback); water uses the
              right axis with a x10 multiplier so both scales stay readable */}
          <section className="panel p-4" aria-label={d.dashboard.chartOilWater}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
              <h2 className="text-sm font-bold">{d.dashboard.chartOilWater}</h2>
              <span className="text-[11px] text-slate-400">
                {t(d.dashboard.scopeNote, { wells: scopeWells.map((w) => w.id).join(', ') || '—' })} · {d.dashboard.chartAxisNote}
              </span>
            </div>
            <ResponsiveContainer width="100%" height={280}>
              <RLineChart data={oilWaterPoints} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={document.documentElement.classList.contains('dark') ? '#1e293b' : '#e2e8f0'} />
                <RXAxis dataKey="date" tick={{ fontSize: 11, fill: '#94a3b8' }} minTickGap={28} />
                <RYAxis yAxisId="oil" tick={{ fontSize: 11, fill: '#94a3b8' }} width={44} label={{ value: d.dashboard.axisOilLabel, angle: -90, position: 'insideLeft', fontSize: 11, fill: '#94a3b8' }} />
                <RYAxis yAxisId="water" orientation="right" tick={{ fontSize: 11, fill: '#94a3b8' }} width={56} label={{ value: d.dashboard.axisWaterLabel, angle: 90, position: 'insideRight', fontSize: 11, fill: '#94a3b8' }} />
                <RTooltip contentStyle={{ background: document.documentElement.classList.contains('dark') ? '#142033' : '#ffffff', border: '1px solid #94a3b8', borderRadius: 8, fontSize: 12 }} />
                <RLegend wrapperStyle={{ fontSize: 11 }} />
                {oilSeries.map((sr) => (
                  <RLine
                    key={sr.key}
                    yAxisId="oil"
                    dataKey={sr.key}
                    name={sr.label}
                    stroke={sr.color}
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                ))}
                {waterSeries.map((sr) => (
                  <RLine
                    key={sr.key}
                    yAxisId="water"
                    dataKey={sr.key}
                    name={sr.label}
                    stroke={sr.color}
                    strokeWidth={1.5}
                    strokeDasharray="5 4"
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                ))}
              </RLineChart>
            </ResponsiveContainer>
          </section>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <section className="panel p-4" aria-label={d.dashboard.chartPressure}>
              <h2 className="mb-2 text-sm font-bold">
                {d.dashboard.chartPressure}
                {selectedWell ? <span className="ml-1 text-[11px] font-medium text-slate-400">({selectedWell.id})</span> : null}
              </h2>
              <TrendChart
                points={pressurePoints}
                series={[
                  { key: 'thp', label: d.dashboard.legendThp, color: CHART_COLORS.thp },
                  { key: 'cp', label: d.dashboard.legendCp, color: CHART_COLORS.cp },
                  { key: 'pip', label: d.dashboard.legendPip, color: CHART_COLORS.pip },
                ]}
                height={220}
              />
            </section>
            <section className="panel p-4" aria-label={d.dashboard.chartWc}>
              <h2 className="mb-2 text-sm font-bold">
                {d.dashboard.chartWc}
                {selectedWell ? <span className="ml-1 text-[11px] font-medium text-slate-400">({selectedWell.id})</span> : null}
              </h2>
              <TrendChart points={wcPoints} series={[{ key: 'wc', label: d.dashboard.kpiWc, color: CHART_COLORS.wc }]} height={220} />
            </section>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {/* Deltas */}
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
                      <td className={`num py-1.5 text-right font-bold ${r.up ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                        {r.delta}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {/* PIP is only recorded on monitored days: surface the last
                  measured value so the row never reads as "missing data". */}
              {pipLastKnown && (
                <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {t(d.dashboard.pipLastKnown, {
                    value: fmtNum(pipLastKnown.value, 2),
                    date: fmtDate(pipLastKnown.date),
                  })}
                </p>
              )}
            </section>

            {/* Alerts summary + forecast preview */}
            <div className="space-y-4 rise-list">
              <section className="panel p-4" aria-label={d.dashboard.alertsTitle}>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold">{d.dashboard.alertsTitle}</h2>
                  <button type="button" className="text-xs font-semibold text-accent hover:underline" onClick={() => onNavigate('analysis')}>
                    {d.dashboard.alertsViewAll}
                  </button>
                </div>
                <ul className="mt-2 space-y-1.5">
                  {alerts.length === 0 && <li className="text-sm text-slate-500 dark:text-slate-400">{d.analysis.allNormal}</li>}
                  {alerts.slice(0, 6).map((a, i) => (
                    <li key={`${a.well}-${a.code}-${i}`} className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate">
                        <span className="font-bold text-accent-strong dark:text-accent">{a.well}</span>
                        {' · '}
                        {d.analysis[`rule_${a.code}` as keyof typeof d.analysis] as string}
                      </span>
                      <StatusBadge level={a.level} small />
                    </li>
                  ))}
                </ul>
              </section>

              <section className="panel p-4" aria-label={d.dashboard.forecastPreview}>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold">{d.dashboard.forecastPreview}</h2>
                  <button type="button" className="text-xs font-semibold text-accent hover:underline" onClick={() => onNavigate('forecast')}>
                    {d.dashboard.goForecast}
                  </button>
                </div>
                {selectedWell && (
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {t(d.dashboard.wellContext, { well: selectedWell.id })}
                  </p>
                )}
                {forecast7 && forecast7.d7 !== null ? (
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                      <p className="text-[11px] font-semibold uppercase text-slate-500 dark:text-slate-400">{d.forecast.proj7}</p>
                      <p className="num text-xl font-extrabold text-accent">
                        {fmtNum(forecast7.d7 ?? 0, 2)} <span className="text-xs font-medium text-slate-500">BOPD</span>
                      </p>
                      {regForecast?.d7 != null && (
                        <p className="num text-[11px] text-slate-500 dark:text-slate-400">
                          {d.forecast.methodRegression}: {fmtNum(regForecast.d7, 2)}
                        </p>
                      )}
                    </div>
                    <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                      <p className="text-[11px] font-semibold uppercase text-slate-500 dark:text-slate-400">{d.forecast.proj30}</p>
                      <p className="num text-xl font-extrabold text-accent">
                        {fmtNum(forecast7.d30 ?? 0, 2)} <span className="text-xs font-medium text-slate-500">BOPD</span>
                      </p>
                      {regForecast?.d30 != null && (
                        <p className="num text-[11px] text-slate-500 dark:text-slate-400">
                          {d.forecast.methodRegression}: {fmtNum(regForecast.d30, 2)}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{d.dashboard.forecastNotReady}</p>
                )}
              </section>
            </div>
          </div>

          {/* Stock summary */}
          <section className="panel p-4" aria-label={d.dashboard.stockSummary}>
            <h2 className="mb-2 text-sm font-bold">{d.dashboard.stockSummary}</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {lastKbe && (
                <>
                  <StockCell label={d.stock.openingStock} value={lastKbe.opening_stock} />
                  <StockCell label={d.stock.oilProduction} value={lastKbe.oil_production} />
                  <StockCell label={d.stock.crudeTransfer} value={lastKbe.crude_transfer} />
                  <StockCell label={d.stock.closingStock} value={lastKbe.closing_stock} />
                </>
              )}
              {lastMos && (
                <>
                  <StockCell label={d.stock.mosOpening} value={lastMos.opening_stock} />
                  <StockCell label={d.stock.mosReceipt} value={lastMos.prod_receipt} />
                  <StockCell label={d.stock.mosLifting} value={lastMos.lifting_crude} />
                  <StockCell label={d.stock.mosClosing} value={lastMos.closing_stock} />
                </>
              )}
              {lastCpa && (
                <>
                  <StockCell label={d.stock.mosOpening} value={lastCpa.opening_stock} />
                  <StockCell label={d.stock.mosReceipt} value={lastCpa.prod_receipt} />
                  <StockCell label={d.stock.mosLifting} value={lastCpa.lifting_crude} />
                  <StockCell label={d.stock.mosClosing} value={lastCpa.closing_stock} />
                </>
              )}
              {!lastKbe && !lastMos && (
                <p className="text-sm text-slate-500 dark:text-slate-400">{d.states.empty}</p>
              )}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">{d.stock.unit}</p>
          </section>
        </>
      )}
    </div>
  );
}

function StockCell({ label, value }: { label: string; value: number }) {
  const { fmtNum } = useI18n();
  return (
    <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
      <p className="num text-lg font-bold">{fmtNum(value)}</p>
    </div>
  );
}
