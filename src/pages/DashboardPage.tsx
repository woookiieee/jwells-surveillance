// Home dashboard: KPI report cards, trend charts, latest-vs-previous deltas,
// alert summary, 7/30-day forecast preview, and latest stock summary.

import { motion } from 'motion/react';
import { useReducedMotion } from 'motion/react';
import { useMemo } from 'react';
import Counter from '../components/reactbits/Counter';
import SpotlightCard from '../components/reactbits/SpotlightCard';
import { CHART_COLORS, TrendChart, type TrendPoint } from '../components/charts/TrendChart';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useAppData } from '../lib/AppDataContext';
import { useI18n, t } from '../lib/i18n';
import { useTheme } from '../lib/theme';
import { deltaVsPrevious, grossFluid, waterCut } from '../lib/calc/production';
import type { DailyRecord } from '../lib/types';
import { forecastArps } from '../lib/ml/arps';
import { projectRegression } from '../lib/ml/train';

export function DashboardPage({ onNavigate }: { onNavigate: (page: string) => void }) {
  const { snapshot, selectedWell, models, retraining, alertsFor } = useAppData();
  const { d, fmtNum, fmtDate } = useI18n();
  const { theme } = useTheme();
  const reduce = useReducedMotion();

  const wellRows = useMemo<DailyRecord[]>(
    () =>
      snapshot && selectedWell
        ? snapshot.daily.filter((r) => r.well_id === selectedWell.id).sort((a, b) => a.date.localeCompare(b.date))
        : [],
    [snapshot, selectedWell],
  );
  const latest = wellRows[wellRows.length - 1] ?? null;
  const prev = wellRows.length > 1 ? wellRows[wellRows.length - 2] : null;
  const model = selectedWell ? models[selectedWell.id] : undefined;

  const productionPoints = useMemo<TrendPoint[]>(
    () =>
      wellRows.map((r) => ({
        date: r.date,
        values: { bopd: r.bopd, bwpd: r.bwpd, bfpd: grossFluid(r.bopd, r.bwpd) },
      })),
    [wellRows],
  );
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

  const alerts = selectedWell ? alertsFor(selectedWell.id) : [];
  const worst = alerts.some((a) => a.level === 'critical')
    ? 'critical'
    : alerts.some((a) => a.level === 'warning')
      ? 'warning'
      : 'normal';

  const kpiItems = latest
    ? [
        { key: 'oil', label: d.dashboard.kpiOil, value: latest.bopd, decimals: 2, color: CHART_COLORS.bopd },
        { key: 'water', label: d.dashboard.kpiWater, value: latest.bwpd, decimals: 1, color: CHART_COLORS.bwpd },
        { key: 'gross', label: d.dashboard.kpiGross, value: grossFluid(latest.bopd, latest.bwpd), decimals: 1, color: CHART_COLORS.bfpd },
        { key: 'wc', label: d.dashboard.kpiWc, value: waterCut(latest.bopd, latest.bwpd), decimals: 1, color: CHART_COLORS.wc },
        { key: 'runtime', label: d.dashboard.kpiRuntime, value: latest.online_hours, decimals: 1, color: '#64748b' },
        { key: 'thp', label: d.dashboard.kpiThp, value: latest.thp_psi, decimals: 0, color: CHART_COLORS.thp },
      ]
    : [];

  const deltaRows = useMemo(() => {
    if (!latest) return [];
    const mk = (label: string, latestV: number, prevV: number | null) => {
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
    return [
      mk('BOPD', latest.bopd, prev?.bopd ?? null),
      mk(d.dashboard.kpiWc, waterCut(latest.bopd, latest.bwpd), prev ? waterCut(prev.bopd, prev.bwpd) : null),
      mk('THP (Psi)', latest.thp_psi, prev?.thp_psi ?? null),
      mk('CP (Psi)', latest.cp_psi, prev?.cp_psi ?? null),
      mk(
        'PIP (Psi)',
        latest.pip_avg_psi ?? latest.thp_psi,
        prev ? prev.pip_avg_psi ?? prev.thp_psi : null,
      ),
    ];
  }, [latest, prev, d, fmtNum]);

  const forecast7 = useMemo(() => {
    if (!model?.arps.ok || !latest) return null;
    const f = forecastArps(model.arps.model, 30, model.arpsStartT);
    return { d7: f[7]?.q ?? null, d30: f[30]?.q ?? null };
  }, [model, latest]);

  const regForecast = useMemo(() => {
    if (!model?.regression.ok || !latest) return null;
    const f = projectRegression(model, latest, 30);
    return { d7: f[7]?.q ?? null, d30: f[30]?.q ?? null };
  }, [model, latest]);

  const lastKbe = snapshot?.kbe[snapshot.kbe.length - 1] ?? null;
  const lastMos = snapshot?.mos[snapshot.mos.length - 1] ?? null;
  const lastCpa = snapshot?.cpa[snapshot.cpa.length - 1] ?? null;

  if (!latest && !retraining) {
    return (
      <div className="panel p-8 text-center">
        <p className="text-sm text-slate-500 dark:text-slate-400">{d.dashboard.emptyData}</p>
        <button type="button" className="btn-primary mt-4" onClick={() => onNavigate('entry')}>
          {d.dashboard.goEntry}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-extrabold">{d.dashboard.title}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {selectedWell &&
              t(d.dashboard.wellContext, { well: selectedWell.id }) +
                (latest ? ` · ${t(d.dashboard.lastUpdated, { date: fmtDate(latest.date), hour: latest.hour })}` : '') +
                ` · ${t(d.dashboard.records, { count: wellRows.length })}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {retraining && <span className="text-xs text-slate-500 dark:text-slate-400">{d.states.retraining}</span>}
          <StatusBadge level={worst} small />
        </div>
      </div>

      {/* KPI cards (React Bits SpotlightCard + Counter odometer) */}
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

      {/* Trends */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="panel p-4" aria-label={d.dashboard.chartProduction}>
          <h2 className="mb-2 text-sm font-bold">{d.dashboard.chartProduction}</h2>
          <TrendChart
            points={productionPoints}
            series={[
              { key: 'bopd', label: d.dashboard.legendBopd, color: CHART_COLORS.bopd },
              { key: 'bwpd', label: d.dashboard.legendBwpd, color: CHART_COLORS.bwpd },
              { key: 'bfpd', label: d.dashboard.legendBfpd, color: CHART_COLORS.bfpd },
            ]}
            height={220}
          />
        </section>
        <section className="panel p-4" aria-label={d.dashboard.chartPressure}>
          <h2 className="mb-2 text-sm font-bold">{d.dashboard.chartPressure}</h2>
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
        </section>

        {/* Alerts summary + forecast preview */}
        <div className="space-y-4">
          <section className="panel p-4" aria-label={d.dashboard.alertsTitle}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">{d.dashboard.alertsTitle}</h2>
              <button type="button" className="text-xs font-semibold text-accent hover:underline" onClick={() => onNavigate('analysis')}>
                {d.dashboard.alertsViewAll}
              </button>
            </div>
            <ul className="mt-2 space-y-1.5">
              {alerts.length === 0 && <li className="text-sm text-slate-500 dark:text-slate-400">{d.analysis.allNormal}</li>}
              {alerts.slice(0, 4).map((a, i) => (
                <li key={`${a.code}-${i}`} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">{d.analysis[`rule_${a.code}` as keyof typeof d.analysis] as string}</span>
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

      <section className="panel p-4" aria-label={d.dashboard.chartWc}>
        <h2 className="mb-2 text-sm font-bold">{d.dashboard.chartWc}</h2>
        <TrendChart points={wcPoints} series={[{ key: 'wc', label: d.dashboard.kpiWc, color: CHART_COLORS.wc }]} height={180} />
      </section>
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
