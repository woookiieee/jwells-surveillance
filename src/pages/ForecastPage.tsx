// Forecast page: Arps decline (all three families, engineer picks the line)
// vs multivariate regression, 7/30-day BOPD projections, and the most
// influential parameters. Client-side only.

import { useMemo } from 'react';
import { useState } from 'react';
import { motion } from 'motion/react';
import { useReducedMotion } from 'motion/react';
import { CHART_COLORS, TrendChart, type TrendPoint } from '../components/charts/TrendChart';
import { PageHeader } from '../components/PageHeader';
import { WellSwitch } from '../components/WellSwitch';
import { PageLegend } from '../components/PageLegend';
import CountUp from '../components/reactbits/CountUp';
import { useAppData } from '../lib/AppDataContext';
import { useI18n, t } from '../lib/i18n';
import { forecastArps, type ArpsFit, type ArpsKind } from '../lib/ml/arps';
import { projectRegression } from '../lib/ml/train';
import { dayIndex } from '../lib/ml/train';
import type { ModelResult } from '../lib/ml/train';

const PROJ_DAYS = 30;

type ArpsMethod = 'auto' | ArpsKind;

const ARPS_KINDS: ArpsKind[] = ['exponential', 'hyperbolic', 'harmonic'];

export function ForecastPage() {
  const { snapshot, selectedWell, models, retraining } = useAppData();
  const { d, fmtNum, fmtDate } = useI18n();
  const reduce = useReducedMotion();
  const [arpsMethod, setArpsMethod] = useState<ArpsMethod>('auto');

  const rows = useMemo(
    () =>
      snapshot && selectedWell
        ? snapshot.daily.filter((r) => r.well_id === selectedWell.id).sort((a, b) => a.date.localeCompare(b.date))
        : [],
    [snapshot, selectedWell],
  );
  const model = selectedWell ? models[selectedWell.id] : undefined;
  const latest = rows[rows.length - 1] ?? null;

  // The engineer picks the decline line; "auto" is the BIC recommendation.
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

  // Combined chart: actuals then both projections from the last actual day.
  const chartPoints = useMemo<TrendPoint[]>(() => {
    if (!latest) return [];
    const lastIdx = dayIndex(latest.date, rows[0].date);
    const points: TrendPoint[] = rows.slice(-60).map((r) => ({
      date: r.date,
      values: { actual: r.bopd },
    }));
    for (let t = 1; t <= PROJ_DAYS; t++) {
      const dt = new Date(`${latest.date}T00:00:00`);
      dt.setDate(dt.getDate() + t);
      const iso = dt.toISOString().slice(0, 10);
      points.push({
        date: iso,
        values: {
          arps: arpsForecast?.[t]?.q ?? null,
          regression: regForecast?.[t]?.q ?? null,
        },
      });
    }
    void lastIdx;
    return points;
  }, [rows, latest, arpsForecast, regForecast]);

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

  // The early return above guarantees `model` exists, so a fit is always set.
  const arps: ModelResult<ArpsFit> = selectedFit ?? { ok: false, reason: 'INSUFFICIENT_DATA', n: 0 };
  const reg = model.regression;

  const arpsKindName = (m: ArpsFit): string =>
    m.kind === 'exponential'
      ? d.forecast.arps_exponential
      : m.kind === 'harmonic'
        ? d.forecast.arps_harmonic
        : t(d.forecast.arps_hyperbolic, { b: m.b });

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

      {/* Projection chart */}
      <section className="panel p-4" aria-label={d.forecast.projChart}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold">{d.forecast.projChart}</h2>
          <span className="rounded border border-dashed border-slate-400 px-2 py-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {d.forecast.forecastLabel}
          </span>
        </div>
        <TrendChart
          points={chartPoints}
          series={[
            { key: 'actual', label: d.forecast.chartActual, color: CHART_COLORS.wc },
            { key: 'arps', label: `${d.forecast.chartArps} · ${arps.ok ? arpsKindName(arps.model) : d.forecast.chartArps}`, color: CHART_COLORS.arps },
            { key: 'regression', label: d.forecast.chartRegression, color: CHART_COLORS.regression },
          ]}
          height={260}
        />
        <p className="mt-1 text-[11px] text-slate-400">
          {d.forecast.retrainNote}
          {latest ? ` (${fmtDate(latest.date)})` : ''}
        </p>
      </section>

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
