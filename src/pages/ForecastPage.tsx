// Forecast page — classic Decline Curve Analysis (DCA) workflow, matching the
// engineer's reference: analysis parameters (b, Di, Dm, Qi, dates, EUR, R/P),
// a Production Forecast chart (monthly BOPD bars + cumulative line on a
// second axis), Rate-vs-Time (semi-log) and Rate-vs-Cumulative diagnostics,
// plus the multivariate regression comparison. All three Arps families are
// fitted; the engineer picks which decline line to project with.

import { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { motion } from 'motion/react';
import { useReducedMotion } from 'motion/react';
import { CHART_COLORS, type TrendPoint } from '../components/charts/TrendChart';
import { PageHeader } from '../components/PageHeader';
import { WellSwitch } from '../components/WellSwitch';
import { PageLegend } from '../components/PageLegend';
import CountUp from '../components/reactbits/CountUp';
import { useAppData } from '../lib/AppDataContext';
import { useI18n, t } from '../lib/i18n';
import { arpsCumulative, arpsRate, arpsTimeToRate, forecastArps, type ArpsFit, type ArpsKind } from '../lib/ml/arps';
import { projectRegression, type ModelResult } from '../lib/ml/train';
import { dayIndex } from '../lib/ml/train';

const PROJ_DAYS = 30;

type ArpsMethod = 'auto' | ArpsKind;

const ARPS_KINDS: ArpsKind[] = ['exponential', 'hyperbolic', 'harmonic'];

// Bars: one per calendar month. rate = average BOPD of that month (analytic
// cumulative over the month's days); cum = history total + forecast cumulative.
function buildForecastSeries(
  m: ArpsFit,
  startT: number,
  startDate: string,
  histCum: number,
  horizonYears: number,
): { label: string; rate: number; cum: number }[] {
  const out: { label: string; rate: number; cum: number }[] = [];
  const months = Math.round(horizonYears * 12);
  const start = new Date(`${startDate}T00:00:00`);
  for (let k = 1; k <= months; k++) {
    const t1 = startT + (30.44 * (k - 1));
    const t2 = startT + (30.44 * k);
    const rate = arpsCumulative(m, t1, t2) / (t2 - t1);
    const cum = histCum + arpsCumulative(m, startT, t2);
    const d = new Date(start);
    d.setMonth(d.getMonth() + k);
    out.push({
      label: `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getFullYear()).slice(2)}`,
      rate,
      cum,
    });
  }
  return out;
}

export function ForecastPage() {
  const { snapshot, selectedWell, models, retraining } = useAppData();
  const { d, fmtNum, fmtDate } = useI18n();
  const reduce = useReducedMotion();
  const [arpsMethod, setArpsMethod] = useState<ArpsMethod>('auto');
  const [horizonYears, setHorizonYears] = useState<1 | 3 | 5>(5);
  const [econLimit, setEconLimit] = useState(1); // BOPD, editable

  const rows = useMemo(
    () =>
      snapshot && selectedWell
        ? snapshot.daily.filter((r) => r.well_id === selectedWell.id).sort((a, b) => a.date.localeCompare(b.date))
        : [],
    [snapshot, selectedWell],
  );
  const model = selectedWell ? models[selectedWell.id] : undefined;
  const latest = rows.at(-1) ?? null;

  const selectedFit: ModelResult<ArpsFit> | undefined = !model
    ? undefined
    : arpsMethod === 'auto'
      ? model.arps
      : model.arpsFits[arpsMethod];

  const arpsForecast = useMemo(
    () => (selectedFit?.ok ? forecastArps(selectedFit.model, PROJ_DAYS, model!.arpsStartT) : null),
    [selectedFit, model],
  );
  const regForecast = useMemo(
    () => (model?.regression.ok && latest ? projectRegression(model, latest, PROJ_DAYS) : null),
    [model, latest],
  );

  const influence = useMemo(() => {
    if (!model?.regression.ok) return [];
    const corr = model.correlations;
    const beta = model.regression.model.beta;
    return [
      { key: 'featHours', label: d.forecast.featHours, corr: corr.hours, coeff: beta[1] },
      { key: 'featHz', label: d.forecast.featHz, corr: corr.hz, coeff: beta[2] },
      { key: 'featPip', label: d.forecast.featPip, corr: corr.pip, coeff: beta[3] },
      { key: 'featWeather', label: d.forecast.featWeather, corr: corr.weather, coeff: beta[4] },
    ].sort((a, b) => Math.abs(b.coeff) - Math.abs(a.coeff));
  }, [model, d]);

  if (!model || model.nPoints === 0) {
    return (
      <div className="panel p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        {retraining ? d.states.retraining : d.dashboard.emptyData}
      </div>
    );
  }

  const arps = selectedFit ?? { ok: false as const, reason: 'INSUFFICIENT_DATA' as const, n: 0 };
  const reg = model.regression;

  const arpsKindName = (m: ArpsFit): string =>
    m.kind === 'exponential'
      ? d.forecast.arps_exponential
      : m.kind === 'harmonic'
        ? d.forecast.arps_harmonic
        : t(d.forecast.arps_hyperbolic, { b: m.b });

  // ---------- DCA numbers for the selected fit ----------
  const dca = useMemo(() => {
    if (!arps.ok || !selectedWell || !latest) return null;
    const m = arps.model;
    const windowStart = model!.arpsWindow.start || rows[0]?.date || latest.date;
    const histCum = rows.reduce((a, r) => a + r.bopd, 0); // all recorded production
    const tLimitRaw = arpsTimeToRate(m, econLimit);
    const capT = 30 * 365;
    const tLimit = Number.isFinite(tLimitRaw) ? Math.min(tLimitRaw, capT) : capT;
    const eurTotal = arpsCumulative(m, 0, tLimit);
    const eurRemain = arpsCumulative(m, model!.arpsStartT, tLimit);
    const qNow = latest.bopd;
    const rp = qNow > 0 ? eurRemain / (qNow * 365) : null;
    const belowLimit = qNow <= econLimit;
    const limitDate = (() => {
      const dt = new Date(`${windowStart}T00:00:00`);
      dt.setDate(dt.getDate() + Math.round(tLimit));
      return dt.toISOString().slice(0, 10);
    })();
    const monthlyFc = buildForecastSeries(m, model!.arpsStartT, latest.date, histCum, horizonYears);
    // monthly average actual rates across all history (for the log diagnostic)
    const byMonth = new Map<string, { sum: number; n: number }>();
    for (const r of rows) {
      const key = r.date.slice(0, 7);
      const e = byMonth.get(key) ?? { sum: 0, n: 0 };
      e.sum += r.bopd;
      e.n += 1;
      byMonth.set(key, e);
    }
    const monthlyActual = Array.from(byMonth.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([key, e]) => ({ label: key, rate: e.sum / e.n }))
      .filter((p) => p.rate > 0);
    // fitted monthly average across the fitted window (for the decline line)
    const fitLine: { label: string; rate: number }[] = [];
    if (windowStart) {
      const totalMonths = Math.max(1, Math.ceil(model!.arpsStartT / 30.44));
      for (let k = 1; k <= totalMonths; k++) {
        const t1 = 30.44 * (k - 1);
        const t2 = 30.44 * k;
        fitLine.push({ label: '', rate: arpsCumulative(m, t1, t2) / (t2 - t1) });
      }
      const d0 = new Date(`${windowStart}T00:00:00`);
      fitLine.forEach((p, i) => {
        const dd = new Date(d0);
        dd.setMonth(dd.getMonth() + i);
        p.label = dd.toISOString().slice(0, 7);
      });
    }
    // Rate vs Cumulative: actual monthly (cumulative over ALL history)
    let cumRun = 0;
    const rateVsCum = Array.from(byMonth.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([key, e]) => {
        cumRun += e.sum;
        return { label: key, cum: cumRun, rate: e.sum / e.n };
      });
    // fitted line over the window: x = production before window + analytic cum
    const before = rows.filter((r) => r.date < windowStart).reduce((a, r) => a + r.bopd, 0);
    const fitCum: { label: string; cum: number; rate: number }[] = [];
    if (windowStart) {
      const totalMonths = Math.max(1, Math.ceil(model!.arpsStartT / 30.44));
      for (let k = 1; k <= totalMonths; k++) {
        const t1 = 30.44 * (k - 1);
        const t2 = 30.44 * k;
        const tMid = (t1 + t2) / 2;
        fitCum.push({
          label: '',
          cum: before + arpsCumulative(m, 0, tMid),
          rate: arpsRate(m, tMid),
        });
      }
    }
    return {
      m,
      windowStart,
      windowEnd: model!.arpsWindow.end || latest.date,
      histCum,
      eurTotal,
      eurRemain,
      rp,
      belowLimit,
      limitDate,
      diDay: m.di * 100,
      diYear: (1 - Math.exp(-m.di * 365)) * 100,
      dmMonth: (1 - Math.exp(-m.di * 30.44)) * 100,
      qNow,
      monthlyFc,
      monthlyActual,
      fitLine,
      rateVsCum,
      fitCum,
    };
  }, [arps, selectedWell, latest, model, rows, econLimit, horizonYears]);

  const toolStyle = {
    background: document.documentElement.classList.contains('dark') ? '#142033' : '#ffffff',
    border: '1px solid ' + (document.documentElement.classList.contains('dark') ? '#334155' : '#e2e8f0'),
    borderRadius: 8,
    fontSize: 12,
  };

  return (
    <div className="space-y-4 rise-list">
      <PageHeader title={d.forecast.title} subtitle={d.forecast.subtitle} right={<WellSwitch />} />

      <PageLegend page="forecast" />

      {/* Method comparison cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <motion.section
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="panel p-4"
          aria-label={d.forecast.methodArps}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold">{d.forecast.methodArps}</h2>
            {/* Which decline line to project with is the engineer's call. */}
            <label className="flex items-center gap-1.5 text-xs">
              <span className="font-semibold text-slate-500 dark:text-slate-400">{d.forecast.arpsMethodLabel}</span>
              <select
                className="input !w-auto !py-1 text-xs"
                value={arpsMethod}
                onChange={(e) => setArpsMethod(e.target.value as ArpsMethod)}
                aria-label={d.forecast.arpsMethodLabel}
              >
                <option value="auto">{d.forecast.arps_auto}</option>
                {ARPS_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k === 'exponential' ? d.forecast.arps_exponential : k === 'harmonic' ? d.forecast.arps_harmonic : d.forecast.arps_hyperbolic.replace('{b}', '0<b<1')}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {arps.ok ? (
            <dl className="mt-2 space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.arpsKind}</dt>
                <dd className="font-semibold">{arpsKindName(arps.model)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.qi}</dt>
                <dd className="num font-semibold">{fmtNum(arps.model.qi, 2)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.di}</dt>
                <dd className="num font-semibold">{fmtNum(arps.model.di * 100, 3)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.r2}</dt>
                <dd className="num font-semibold">{fmtNum(arps.r2, 3)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.pointsLabel}</dt>
                <dd className="num font-semibold">{t(d.forecast.points, { n: arps.n })}</dd>
              </div>
              {arpsForecast && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                    <p className="text-[11px] uppercase text-slate-500 dark:text-slate-400">{d.forecast.proj7}</p>
                    <p className="num text-lg font-extrabold text-accent">
                      <CountUp to={arpsForecast[7]?.q ?? 0} decimals={2} duration={1} separator="," />
                    </p>
                  </div>
                  <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                    <p className="text-[11px] uppercase text-slate-500 dark:text-slate-400">{d.forecast.proj30}</p>
                    <p className="num text-lg font-extrabold text-accent">
                      <CountUp to={arpsForecast[30]?.q ?? 0} decimals={2} duration={1} separator="," />
                    </p>
                  </div>
                </div>
              )}
            </dl>
          ) : (
            <p className="mt-2 text-sm text-amber-600 dark:text-amber-400">
              {t(d.forecast.insufficientMsg, { well: selectedWell?.id ?? '', min: arps.reason === 'INSUFFICIENT_DATA' ? 14 : 20, n: arps.n })}
            </p>
          )}
        </motion.section>

        <motion.section
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.06 }}
          className="panel p-4"
          aria-label={d.forecast.methodRegression}
        >
          <h2 className="text-sm font-bold">{d.forecast.methodRegression}</h2>
          {reg.ok ? (
            <dl className="mt-2 space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.r2}</dt>
                <dd className="num font-semibold">{fmtNum(reg.r2, 3)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.pointsLabel}</dt>
                <dd className="num font-semibold">{t(d.forecast.points, { n: reg.n })}</dd>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{d.forecast.weightsNote}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{d.forecast.weatherCategorical}</p>
              {regForecast && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                    <p className="text-[11px] uppercase text-slate-500 dark:text-slate-400">{d.forecast.proj7}</p>
                    <p className="num text-lg font-extrabold text-sky-500">
                      <CountUp to={regForecast[7]?.q ?? 0} decimals={2} duration={1} separator="," />
                    </p>
                  </div>
                  <div className="rounded border border-slate-200 p-2 dark:border-slate-800">
                    <p className="text-[11px] uppercase text-slate-500 dark:text-slate-400">{d.forecast.proj30}</p>
                    <p className="num text-lg font-extrabold text-sky-500">
                      <CountUp to={regForecast[30]?.q ?? 0} decimals={2} duration={1} separator="," />
                    </p>
                  </div>
                </div>
              )}
            </dl>
          ) : (
            <p className="mt-2 text-sm text-amber-600 dark:text-amber-400">
              {t(d.forecast.insufficientMsg, { well: selectedWell?.id ?? '', min: 20, n: reg.n })}
            </p>
          )}
        </motion.section>
      </div>

      {/* All three Arps families, fitted; the engineer picks the line */}
      <section className="panel p-4" aria-label={d.forecast.fitsTableTitle}>
        <h2 className="text-sm font-bold">{d.forecast.fitsTableTitle}</h2>
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">{d.forecast.fitsHint}</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <th className="py-1.5">{d.forecast.arpsKind}</th>
                <th className="py-1.5 text-right">{d.forecast.qi}</th>
                <th className="py-1.5 text-right">{d.forecast.di}</th>
                <th className="py-1.5 text-right">{d.forecast.r2}</th>
                <th className="py-1.5 text-right">{d.forecast.pointsLabel}</th>
                <th className="py-1.5 text-right" />
              </tr>
            </thead>
            <tbody>
              {ARPS_KINDS.map((k) => {
                const fit = model.arpsFits[k];
                const active = arpsMethod === k || (arpsMethod === 'auto' && model.arps.ok && model.arps.model.kind === k);
                const recommended = model.arps.ok && model.arps.model.kind === k;
                return (
                  <tr key={k} className={`border-t border-slate-100 dark:border-slate-800 ${active ? 'bg-accent/5' : ''}`}>
                    <td className="py-1.5 font-medium">
                      {k === 'exponential' ? d.forecast.arps_exponential : k === 'harmonic' ? d.forecast.arps_harmonic : d.forecast.arps_hyperbolic.replace('{b}', '0<b<1')}
                      {active && (
                        <span className="ml-2 rounded-full border border-accent/50 bg-accent/10 px-2 py-0.5 text-[10px] font-bold text-accent-strong dark:text-accent">
                          {arpsMethod === 'auto' ? d.forecast.recommendedTag : d.forecast.selectedTag}
                        </span>
                      )}
                      {active && arpsMethod !== 'auto' && recommended && (
                        <span className="ml-1 text-[10px] text-slate-400">({d.forecast.recommendedTag})</span>
                      )}
                    </td>
                    {fit.ok ? (
                      <>
                        <td className="num py-1.5 text-right">{fmtNum(fit.model.qi, 2)}</td>
                        <td className="num py-1.5 text-right">{fmtNum(fit.model.di * 100, 3)}</td>
                        <td className="num py-1.5 text-right">{fmtNum(fit.r2, 3)}</td>
                        <td className="num py-1.5 text-right">{fit.n}</td>
                        <td className="py-1.5 text-right">
                          <button
                            type="button"
                            disabled={arpsMethod === k}
                            onClick={() => setArpsMethod(k)}
                            className={`min-h-[32px] rounded px-2.5 text-xs font-bold transition ${
                              arpsMethod === k
                                ? 'cursor-default bg-accent/15 text-accent-strong dark:text-accent'
                                : 'border border-slate-300 text-slate-600 hover:border-accent hover:text-accent dark:border-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {d.forecast.useThisFit}
                          </button>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="py-1.5 text-right text-slate-400" colSpan={4}>
                          {d.forecast.insufficientFit}
                        </td>
                        <td className="py-1.5 text-right" />
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Classic DCA parameters + results (reference: engineer's DCA report) */}
      {dca && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <section className="panel p-4" aria-label={d.forecast.dcaTitle}>
            <h2 className="text-sm font-bold">{d.forecast.dcaTitle}</h2>
            <dl className="mt-2 space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.arpsKind}</dt>
                <dd className="font-semibold">{arpsKindName(dca.m)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">b</dt>
                <dd className="num font-semibold">{fmtNum(dca.m.b, 3)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.diDay}</dt>
                <dd className="num font-semibold">{fmtNum(dca.diDay, 3)} %</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.diYear}</dt>
                <dd className="num font-semibold">{fmtNum(dca.diYear, 1)} %</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.dmMonth}</dt>
                <dd className="num font-semibold">{fmtNum(dca.dmMonth, 2)} %</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.dateFrom}</dt>
                <dd className="num font-semibold">{fmtDate(dca.windowStart)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.dateTo}</dt>
                <dd className="num font-semibold">{fmtDate(dca.windowEnd)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.qi}</dt>
                <dd className="num font-semibold">{fmtNum(dca.m.qi, 2)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.qNow}</dt>
                <dd className="num font-semibold">{fmtNum(dca.qNow, 2)}</dd>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.econLimit}</dt>
                <dd>
                  <input
                    type="number"
                    min="0.1"
                    step="0.1"
                    className="input num !w-24 !py-1 text-right text-xs"
                    value={econLimit}
                    onChange={(e) => setEconLimit(Math.max(0.1, Number(e.target.value) || 0.1))}
                    aria-label={d.forecast.econLimit}
                  />
                </dd>
              </div>
            </dl>
          </section>

          <section className="panel p-4" aria-label={d.forecast.dcaResult}>
            <h2 className="text-sm font-bold">{d.forecast.dcaResult}</h2>
            <dl className="mt-2 space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.eur}</dt>
                <dd className="num font-extrabold text-accent">{fmtNum(dca.eurTotal, 0)} bbl</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.eurRemain}</dt>
                <dd className="num font-semibold">{fmtNum(dca.eurRemain, 0)} bbl</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.rp}</dt>
                <dd className="num font-semibold">{dca.rp !== null ? `${fmtNum(dca.rp, 1)} thn` : '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">{d.forecast.limitDate}</dt>
                <dd className="num font-semibold">{fmtDate(dca.limitDate)}</dd>
              </div>
            </dl>
            {dca.belowLimit && (
              <p className="mt-2 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-300">
                {d.forecast.belowLimitNote}
              </p>
            )}
          </section>
        </div>
      )}

      {/* Production Forecast: monthly BOPD bars + cumulative line (reference
          chart from the engineer), horizon selectable */}
      {dca && (
        <section className="panel p-4" aria-label={d.forecast.fcTitle}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold">{d.forecast.fcTitle}</h2>
            <div className="flex items-center gap-1.5 text-xs">
              <span className="font-semibold text-slate-500 dark:text-slate-400">{d.forecast.horizon}</span>
              {([1, 3, 5] as const).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => setHorizonYears(h)}
                  aria-pressed={horizonYears === h}
                  className={`min-h-[32px] rounded-full px-3 text-xs font-bold transition ${
                    horizonYears === h
                      ? 'bg-ink text-bone dark:bg-bone dark:text-ink'
                      : 'border border-slate-300 text-slate-600 dark:border-slate-600 dark:text-slate-300'
                  }`}
                >
                  {h === 1 ? d.forecast.h1 : h === 3 ? d.forecast.h3 : d.forecast.h5}
                </button>
              ))}
            </div>
          </div>
          <ResponsiveContainer width="100%" height={300}>
            <ComposedChart data={dca.monthlyFc} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={document.documentElement.classList.contains('dark') ? '#1e293b' : '#e2e8f0'} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} minTickGap={28} />
              <YAxis yAxisId="rate" tick={{ fontSize: 11, fill: '#94a3b8' }} width={44} label={{ value: 'BOPD', angle: -90, position: 'insideLeft', fontSize: 11, fill: '#94a3b8' }} />
              <YAxis yAxisId="cum" orientation="right" tick={{ fontSize: 11, fill: '#94a3b8' }} width={64} label={{ value: 'Kumulatif (bbl)', angle: 90, position: 'insideRight', fontSize: 11, fill: '#94a3b8' }} />
              <RTooltip contentStyle={toolStyle} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar yAxisId="rate" dataKey="rate" name={d.forecast.fcBars} fill="#5b9bd5" radius={[2, 2, 0, 0]} isAnimationActive={false} />
              <Line yAxisId="cum" dataKey="cum" name={d.forecast.fcCum} stroke="#e28743" strokeWidth={2} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
          <p className="mt-1 text-[11px] text-slate-400">{d.forecast.cumNote}</p>
        </section>
      )}

      {/* Diagnostics: Rate vs Time (semi-log) + Rate vs Cumulative */}
      {dca && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <section className="panel p-4" aria-label={d.forecast.rateTimeTitle}>
            <h2 className="mb-2 text-sm font-bold">{d.forecast.rateTimeTitle}</h2>
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={dca.monthlyActual} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={document.documentElement.classList.contains('dark') ? '#1e293b' : '#e2e8f0'} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} minTickGap={24} />
                <YAxis scale="log" allowDataOverflow domain={['auto', 'auto']} tick={{ fontSize: 10, fill: '#94a3b8' }} width={44} />
                <RTooltip contentStyle={toolStyle} />
                <Line dataKey="rate" name={d.forecast.legendActual} stroke={CHART_COLORS.wc} dot={false} strokeWidth={1.5} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
            <p className="mt-1 text-[11px] text-slate-400">{d.forecast.rateTimeNote}</p>
          </section>
          <section className="panel p-4" aria-label={d.forecast.rateCumTitle}>
            <h2 className="mb-2 text-sm font-bold">{d.forecast.rateCumTitle}</h2>
            <ResponsiveContainer width="100%" height={220}>
              <LineChart margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={document.documentElement.classList.contains('dark') ? '#1e293b' : '#e2e8f0'} />
                <XAxis
                  dataKey="cum"
                  type="number"
                  tick={{ fontSize: 10, fill: '#94a3b8' }}
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={(v: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(v)}
                />
                <YAxis dataKey="rate" tick={{ fontSize: 10, fill: '#94a3b8' }} width={44} />
                <RTooltip contentStyle={toolStyle} />
                <Line data={dca.rateVsCum} dataKey="rate" name={d.forecast.legendActual} stroke={CHART_COLORS.wc} dot={false} strokeWidth={1.5} isAnimationActive={false} />
                <Line data={dca.fitCum} dataKey="rate" name={d.forecast.legendFit} stroke="#ef4444" dot={false} strokeWidth={2} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
            <p className="mt-1 text-[11px] text-slate-400">{d.forecast.rateCumNote}</p>
          </section>
        </div>
      )}

      {/* Influence panel */}
      {reg.ok && (
        <section className="panel p-4" aria-label={d.forecast.influenceTitle}>
          <h2 className="text-sm font-bold">{d.forecast.influenceTitle}</h2>
          <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">{d.forecast.influenceDesc}</p>
          <ul className="space-y-2">
            {influence.map((f) => {
              const maxAbs = Math.max(...influence.map((x) => Math.abs(x.coeff)), 0.0001);
              const width = (Math.abs(f.coeff) / maxAbs) * 100;
              const positive = f.coeff >= 0;
              return (
                <li key={f.key}>
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium">{f.label}</span>
                    <span className="num text-xs text-slate-500 dark:text-slate-400">
                      {t(d.forecast.corr, { r: fmtNum(f.corr, 2) })} · {t(d.forecast.coeff, { c: fmtNum(f.coeff, 3) })}
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full rounded bg-slate-200 dark:bg-slate-800">
                    <div
                      className={`h-2 rounded ${positive ? 'bg-emerald-500' : 'bg-red-500'}`}
                      style={{ width: `${width}%` }}
                      role="presentation"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
