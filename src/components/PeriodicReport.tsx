// Dynamic periodic report (user feedback): monthly/yearly aggregation whose
// period list is derived from the actual data in real time. Aggregates over
// all wells in the Well Scope checklist.

import { useMemo, useState } from 'react';
import { CHART_COLORS, TrendChart, type TrendPoint } from './charts/TrendChart';
import { useAppData } from '../lib/AppDataContext';
import { useI18n, t } from '../lib/i18n';
import { waterCut } from '../lib/calc/production';

type PeriodType = 'monthly' | 'yearly';

interface StockRow {
  date: string;
  opening_stock: number;
  closing_stock: number;
}

export function PeriodicReport() {
  const { snapshot, wells, checkedWellIds } = useAppData();
  const { d, t, fmtNum, fmtDate } = useI18n();
  const [periodType, setPeriodType] = useState<PeriodType>('monthly');
  const [manualPeriod, setManualPeriod] = useState<string | null>(null);

  const scopeWells = useMemo(() => wells.filter((w) => checkedWellIds.includes(w.id)), [wells, checkedWellIds]);
  const ids = useMemo(() => new Set(scopeWells.map((w) => w.id)), [scopeWells]);

  const scopedRows = useMemo(
    () => (snapshot?.daily ?? []).filter((r) => ids.has(r.well_id)),
    [snapshot, ids],
  );

  // Period options are derived from the data, so they always follow real time.
  const periods = useMemo(() => {
    const set = new Set<string>();
    for (const r of scopedRows) {
      set.add(periodType === 'monthly' ? r.date.slice(0, 7) : r.date.slice(0, 4));
    }
    return Array.from(set).sort().reverse();
  }, [scopedRows, periodType]);

  const period = manualPeriod !== null && periods.includes(manualPeriod) ? manualPeriod : periods[0] ?? null;
  const inPeriod = (date: string): boolean =>
    period !== null && (periodType === 'monthly' ? date.slice(0, 7) === period : date.slice(0, 4) === period);

  const rowsInPeriod = useMemo(() => scopedRows.filter((r) => inPeriod(r.date)), [scopedRows, period]);

  const stats = useMemo(() => {
    const totalOil = rowsInPeriod.reduce((a, r) => a + r.bopd, 0);
    const totalWater = rowsInPeriod.reduce((a, r) => a + r.bwpd, 0);
    const gross = totalOil + totalWater;
    const days = new Set(rowsInPeriod.map((r) => r.date)).size;
    const avg = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    return {
      totalOil,
      totalWater,
      gross,
      days,
      hours: rowsInPeriod.reduce((a, r) => a + r.online_hours, 0),
      avgBopd: days > 0 ? totalOil / days : null,
      avgBwpd: days > 0 ? totalWater / days : null,
      wc: gross > 0 ? (totalWater / gross) * 100 : null,
      avgThp: avg(rowsInPeriod.map((r) => r.thp_psi)),
      avgCp: avg(rowsInPeriod.map((r) => r.cp_psi)),
      avgPip: avg(rowsInPeriod.map((r) => r.pip_avg_psi).filter((v): v is number => v !== null)),
    };
  }, [rowsInPeriod]);

  const perWell = useMemo(
    () =>
      scopeWells.map((w) => {
        const rs = rowsInPeriod.filter((r) => r.well_id === w.id);
        const oil = rs.reduce((a, r) => a + r.bopd, 0);
        const water = rs.reduce((a, r) => a + r.bwpd, 0);
        return {
          id: w.id,
          oil,
          water,
          wc: waterCut(oil, water),
          hours: rs.reduce((a, r) => a + r.online_hours, 0),
        };
      }),
    [scopeWells, rowsInPeriod],
  );

  const chartPoints = useMemo<TrendPoint[]>(() => {
    const dates = Array.from(new Set(rowsInPeriod.map((r) => r.date))).sort();
    return dates.map((date) => ({
      date,
      values: {
        bopd: rowsInPeriod.filter((r) => r.date === date).reduce((a, r) => a + r.bopd, 0),
      },
    }));
  }, [rowsInPeriod]);

  const stockRange = (rows: StockRow[]): { start: number; end: number } | null => {
    const inRange = rows.filter((r) => inPeriod(r.date)).sort((a, b) => a.date.localeCompare(b.date));
    if (inRange.length === 0) return null;
    return { start: inRange[0].opening_stock, end: inRange[inRange.length - 1].closing_stock };
  };

  const periodLabel =
    period === null
      ? '—'
      : periodType === 'monthly'
        ? fmtDate(`${period}-01`)
        : period;

  const stat = (label: string, value: string): { label: string; value: string } => ({ label, value });
  const statItems = [
    stat(d.periodic.totalOil, fmtNum(stats.totalOil)),
    stat(d.periodic.totalWater, fmtNum(stats.totalWater)),
    stat(d.periodic.totalGross, fmtNum(stats.gross)),
    stat(d.periodic.avgBopd, stats.avgBopd !== null ? fmtNum(stats.avgBopd, 2) : d.common.na),
    stat(d.periodic.avgBwpd, stats.avgBwpd !== null ? fmtNum(stats.avgBwpd, 2) : d.common.na),
    stat(d.periodic.avgWc, stats.wc !== null ? `${fmtNum(stats.wc, 1)} %` : d.common.na),
    stat(d.periodic.totalHours, fmtNum(stats.hours, 1)),
    stat(d.periodic.daysCount, String(stats.days)),
    stat(d.periodic.avgThp, stats.avgThp !== null ? fmtNum(stats.avgThp, 2) : d.common.na),
    stat(d.periodic.avgCp, stats.avgCp !== null ? fmtNum(stats.avgCp, 2) : d.common.na),
    stat(d.periodic.avgPip, stats.avgPip !== null ? fmtNum(stats.avgPip, 2) : d.common.na),
  ];

  const stockLines: [string, { start: number; end: number } | null][] = [
    [d.periodic.stockKbe, stockRange(snapshot?.kbe ?? [])],
    [d.periodic.stockMos, stockRange(snapshot?.mos ?? [])],
    [d.periodic.stockCpa, stockRange(snapshot?.cpa ?? [])],
  ];

  return (
    <div className="space-y-4">
      <section className="panel p-4">
        <h2 className="text-sm font-bold">{d.periodic.title}</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{d.periodic.subtitle}</p>
        <p className="mt-0.5 text-[11px] text-slate-400">{d.periodic.dbNote}</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label className="field-label" htmlFor="periodic-type">{d.periodic.periodType}</label>
            <select
              id="periodic-type"
              className="input !w-auto"
              value={periodType}
              onChange={(e) => {
                setPeriodType(e.target.value as PeriodType);
                setManualPeriod(null);
              }}
            >
              <option value="monthly">{d.periodic.monthly}</option>
              <option value="yearly">{d.periodic.yearly}</option>
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="periodic-pick">
              {periodType === 'monthly' ? d.periodic.chooseMonth : d.periodic.chooseYear}
            </label>
            <select
              id="periodic-pick"
              className="input !w-auto"
              value={period ?? ''}
              onChange={(e) => setManualPeriod(e.target.value)}
            >
              {periods.length === 0 && <option value="">—</option>}
              {periods.map((p) => (
                <option key={p} value={p}>
                  {periodType === 'monthly' ? fmtDate(`${p}-01`) : p}
                </option>
              ))}
            </select>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t(d.periodic.scopeNote, {
              n: scopeWells.length,
              wells: scopeWells.map((w) => w.id).join(', ') || '—',
            })}
            {' · '}
            <span className="num font-bold text-accent-strong dark:text-accent">{periodLabel}</span>
          </p>
        </div>
      </section>

      {rowsInPeriod.length === 0 ? (
        <div className="panel p-8 text-center text-sm text-slate-500 dark:text-slate-400">{d.periodic.empty}</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            {statItems.map((s) => (
              <div key={s.label} className="rounded border border-slate-200 p-2.5 dark:border-slate-800">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{s.label}</p>
                <p className="num mt-0.5 text-lg font-extrabold">{s.value}</p>
              </div>
            ))}
          </div>

          <section className="panel p-4" aria-label={d.periodic.chartTitle}>
            <h2 className="mb-2 text-sm font-bold">{d.periodic.chartTitle}</h2>
            <TrendChart
              points={chartPoints}
              series={[{ key: 'bopd', label: 'BOPD', color: CHART_COLORS.bopd }]}
              height={220}
            />
          </section>

          <section className="panel p-4" aria-label={d.periodic.perWellTitle}>
            <h2 className="mb-2 text-sm font-bold">{d.periodic.perWellTitle}</h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <th className="py-1.5">{d.periodic.colWell}</th>
                    <th className="py-1.5 text-right">{d.periodic.colOil}</th>
                    <th className="py-1.5 text-right">{d.periodic.colWater}</th>
                    <th className="py-1.5 text-right">{d.periodic.colWc}</th>
                    <th className="py-1.5 text-right">{d.periodic.colHours}</th>
                  </tr>
                </thead>
                <tbody>
                  {perWell.map((r) => (
                    <tr key={r.id} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="py-1.5 font-bold">{r.id}</td>
                      <td className="num py-1.5 text-right">{fmtNum(r.oil)}</td>
                      <td className="num py-1.5 text-right">{fmtNum(r.water)}</td>
                      <td className="num py-1.5 text-right">{fmtNum(r.wc, 1)}</td>
                      <td className="num py-1.5 text-right">{fmtNum(r.hours, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-300">
              {stockLines.map(([label, range]) => (
                <li key={label} className="num">
                  {label}:{' '}
                  {range ? (
                    <span className="font-bold">
                      {fmtNum(range.start)} → {fmtNum(range.end)}
                    </span>
                  ) : (
                    d.common.na
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
