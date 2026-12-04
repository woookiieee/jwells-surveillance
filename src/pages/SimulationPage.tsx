// Simulation page: Method Simulation (what-if on this well's own data) and
// Reporting (Excel/PDF export of the result with an executive summary).
// Visual accents follow the GenCompl.ai reference: a soft peach-to-sky
// gradient hero band, ink-on-bone light mode and ink-glow dark mode.

import { motion, useReducedMotion } from 'motion/react';
import { useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { WellSwitch } from '../components/WellSwitch';
import { PageLegend } from '../components/PageLegend';
import { CHART_COLORS, TrendChart, type TrendPoint } from '../components/charts/TrendChart';
import { useAppData } from '../lib/AppDataContext';
import { useI18n, t } from '../lib/i18n';
import { HORIZONS, defaultValues, simulate, wellContext, type Horizon, type SimulationResult } from '../lib/simulation/engine';
import { METHODS, type BlockReason, type InputKey, type MethodDef, type MethodId } from '../lib/simulation/methods';
import { exportSimulationPdf, exportSimulationXlsx } from '../lib/simulation/reports';
import { evaluateAlerts } from '../lib/alerts/rules';
import { forecastArps } from '../lib/ml/arps';
import type { Dictionary } from '../lib/i18n/id';

const SKY = '#7addfc';
const TERRA = '#e39f81';

type Tab = 'method' | 'report';

function simText(d: Dictionary, key: string, params: Record<string, string | number> = {}): string {
  return t(d.simulation[key as keyof typeof d.simulation] as string, params);
}

export function SimulationPage() {
  const { snapshot, selectedWell, wells, models } = useAppData();
  const { d, lang, fmtNum } = useI18n();
  const reduce = useReducedMotion();
  const [tab, setTab] = useState<Tab>('method');
  const [methodId, setMethodId] = useState<MethodId | null>(null);
  const [values, setValues] = useState<Record<InputKey, number>>({} as Record<InputKey, number>);
  const [horizon, setHorizon] = useState<Horizon>(30);
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [price, setPrice] = useState('');
  const [cost, setCost] = useState('');

  const rows = useMemo(
    () => (snapshot && selectedWell ? snapshot.daily.filter((r) => r.well_id === selectedWell.id) : []),
    [snapshot, selectedWell],
  );
  const ctx = useMemo(() => (selectedWell ? wellContext(selectedWell, rows) : null), [selectedWell, rows]);
  const model = selectedWell ? models[selectedWell.id] : undefined;

  const methodList = useMemo(
    () =>
      METHODS.map((m) => ({
        def: m,
        block: ctx ? m.applies(ctx) : null,
      })),
    [ctx],
  );
  const firstUsable = methodList.find((m) => !m.block)?.def.id ?? null;

  const pick = (id: MethodId) => {
    const def = METHODS.find((m) => m.id === id);
    if (!def || !ctx) return;
    setMethodId(id);
    setValues(defaultValues(def, ctx));
    setResult(null);
  };

  const currentValue = (key: InputKey): number => values[key] ?? 0;
  const setValue = (key: InputKey, v: number) => setValues((cur) => ({ ...cur, [key]: v }));

  const economics =
    Number(price) > 0 && Number(cost) > 0 ? { oilPrice: Number(price), interventionCost: Number(cost) } : null;

  const run = () => {
    if (!selectedWell || !methodId) return;
    const out = simulate({
      well: selectedWell,
      rows,
      models: model,
      methodId,
      values,
      horizon,
      economics,
    });
    if (out.ok) setResult(out);
  };

  const chartPoints = useMemo<TrendPoint[]>(() => {
    if (!result) return [];
    return result.cumulative.baseline.map((b, i) => ({
      date: `${i + 1}`,
      values: { baseline: b, scenario: result.cumulative.scenario[i], delta: result.cumulative.delta[i] },
    }));
  }, [result]);

  const methodDef: MethodDef | null = methodId ? METHODS.find((m) => m.id === methodId) ?? null : null;

  const activeAlerts = useMemo(() => {
    if (!selectedWell) return [];
    return evaluateAlerts(selectedWell, rows).map((a) => {
      const name = d.analysis[`rule_${a.code}` as keyof Dictionary['analysis']] as string;
      return `${name} (${a.level}) ${a.date}`;
    });
  }, [selectedWell, rows, d]);

  const reportReady = result !== null && selectedWell !== null;

  const reportInput = reportReady
    ? {
        d,
        sim: result as SimulationResult,
        lang,
        well: selectedWell,
        alerts: [],
        generatedAtIso: new Date().toISOString(),
      }
    : null;

  return (
    <div className="space-y-4 rise-list">
      {/* Hero band: the one decorative element on this page */}
      <PageHeader title={d.simulation.title} subtitle={d.simulation.subtitle} right={wells.length > 1 ? <WellSwitch /> : undefined} />

      <PageLegend page="simulation" />

      {/* Tabs */}
      <div role="tablist" aria-label={d.simulation.title} className="flex gap-1.5">
        {(['method', 'report'] as Tab[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`min-h-[40px] rounded-full px-4 text-sm font-bold transition ${
              tab === key
                ? 'bg-ink text-bone dark:bg-bone dark:text-ink'
                : 'border border-slate-300 text-slate-600 hover:border-slate-400 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            {key === 'method' ? d.simulation.tabMethod : d.simulation.tabReport}
          </button>
        ))}
      </div>

      {!ctx || rows.length === 0 ? (
        <div className="panel p-8 text-center text-sm text-slate-500 dark:text-slate-400">{d.simulation.needData}</div>
      ) : tab === 'method' ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          {/* Method catalogue */}
          <section className="panel p-4" aria-label={d.simulation.methodCatalog}>
            <h2 className="text-sm font-bold">{d.simulation.methodCatalog}</h2>
            <p className="mb-3 mt-1 text-xs text-slate-500 dark:text-slate-400">{d.simulation.methodsIntro}</p>
            <div className="grid gap-1.5">
              {methodList.map(({ def, block }, i) => {
                const blocked = block !== null;
                const on = methodId === def.id;
                return (
                  <motion.div
                    key={def.id}
                    initial={reduce ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: i * 0.03 }}
                  >
                    <button
                      type="button"
                      onClick={() => (blocked ? undefined : pick(def.id))}
                      aria-pressed={on}
                      disabled={blocked}
                      className={`w-full rounded-card border p-3 text-left transition ${
                        on
                          ? 'border-transparent bg-ink text-bone dark:bg-sky-950/60 dark:text-bone dark:ring-1 dark:ring-sky-400/50'
                          : blocked
                            ? 'cursor-not-allowed border-slate-200 opacity-50 dark:border-slate-800'
                            : 'border-slate-200 hover:border-sky-400 dark:border-slate-800 dark:hover:border-sky-500/60'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 rounded-full"
                          style={{ background: blocked ? '#9da3b9' : on ? SKY : TERRA }}
                        />
                        <span className="text-sm font-bold">{d.simulation[`m_${def.id}` as keyof typeof d.simulation] as string}</span>
                      </span>
                      <span className={`mt-1 block text-xs ${blocked ? '' : 'opacity-80'}`}>
                        {blocked ? simText(d, `block_${block as BlockReason}`) : simText(d, `d_${def.id}`)}
                      </span>
                    </button>
                  </motion.div>
                );
              })}
            </div>
          </section>

          {/* Method detail + inputs */}
          <section className="panel p-4" aria-label={d.simulation.tabMethod}>
            {!methodDef || !ctx ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">{d.simulation.pickMethod}</p>
            ) : (
              <div className="space-y-4">
                <div>
                  <h2 className="text-base font-extrabold">{simText(d, `m_${methodDef.id}`)}</h2>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{simText(d, `d_${methodDef.id}`)}</p>
                </div>
                <div className="grid gap-3 text-sm md:grid-cols-2">
                  <div className="rounded-card border border-slate-200 p-3 dark:border-slate-800">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {d.forecast.influenceTitle ? 'Tujuan' : ''}
                    </p>
                    <p className="mt-1">{simText(d, `g_${methodDef.id}`)}</p>
                  </div>
                  <div className="rounded-card border border-slate-200 p-3 dark:border-slate-800">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Alat & Resources</p>
                    <p className="mt-1">{simText(d, `e_${methodDef.id}`)}</p>
                  </div>
                  <div className="rounded-card border border-sky-300/60 bg-sky-50 p-3 md:col-span-2 dark:border-sky-500/30 dark:bg-sky-950/30">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-sky-700 dark:text-sky-400">Basis Estimasi</p>
                    <p className="mt-1">{simText(d, `h_${methodDef.id}`)}</p>
                  </div>
                </div>

                <div>
                  <p className="field-label">Parameter Input</p>
                  <div className="grid gap-3">
                    {methodDef.inputs.map((inp) => (
                      <div key={inp.key}>
                        <label className="field-label" htmlFor={`p-${inp.key}`}>
                          {simText(d, `p_${inp.key}`)}
                          <span className="font-normal normal-case text-slate-400"> ({inp.unit})</span>
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="range"
                            min={inp.min}
                            max={inp.max}
                            step={inp.step}
                            value={currentValue(inp.key)}
                            onChange={(e) => setValue(inp.key, Number(e.target.value))}
                            className="h-2 flex-1 accent-amber-500"
                            aria-label={`${simText(d, `p_${inp.key}`)} slider`}
                          />
                          <input
                            id={`p-${inp.key}`}
                            type="number"
                            min={inp.min}
                            max={inp.max}
                            step={inp.step}
                            className="input num !w-28"
                            value={values[inp.key] ?? ''}
                            onChange={(e) => setValue(inp.key, e.target.value === '' ? inp.min : Number(e.target.value))}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="mt-2 text-xs text-slate-500 underline-offset-2 hover:text-accent hover:underline dark:text-slate-400"
                    onClick={() => ctx && setValues(defaultValues(methodDef, ctx))}
                  >
                    {d.simulation.resetInputs}
                  </button>
                </div>

                <div>
                  <p className="field-label">{d.simulation.horizonLabel}</p>
                  <div className="flex gap-1.5">
                    {HORIZONS.map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setHorizon(h)}
                        aria-pressed={horizon === h}
                        className={`min-h-[40px] rounded-full px-3 text-xs font-bold transition ${
                          horizon === h
                            ? 'bg-ink text-bone dark:bg-bone dark:text-ink'
                            : 'border border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {simText(d, `horizon_${h}`)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-card border border-slate-200 p-3 dark:border-slate-800">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {d.simulation.econTitle}
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="field-label">{d.simulation.econPrice}</span>
                      <input type="number" min={0} className="input num" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="80" />
                    </label>
                    <label className="block">
                      <span className="field-label">{d.simulation.econCost}</span>
                      <input type="number" min={0} className="input num" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="1000" />
                    </label>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">{d.simulation.econHint}</p>
                </div>

                <button type="button" className="btn-primary w-full" onClick={run}>
                  {result ? d.simulation.rerun : d.simulation.run}
                </button>
              </div>
            )}
          </section>

          {/* Result */}
          <section className="panel p-4 xl:col-span-1" aria-label={d.simulation.resultTitle}>
            <h2 className="text-sm font-bold">{d.simulation.resultTitle}</h2>
            {!result ? (
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{d.simulation.pickMethod}</p>
            ) : (
              <div className="mt-2 space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <ResultCell
                    label={d.simulation.upliftPct}
                    value={`${fmtNum((result.factor - 1) * 100, 1)} %`}
                    positive={(result.factor - 1) * 100 >= 0}
                    big
                  />
                  <ResultCell label={d.simulation.sumDelta} value={`${fmtNum(result.cumulative.delta[result.horizon - 1])} bbl`} />
                  <ResultCell label={d.simulation.factor} value={`${fmtNum(result.factor, 3)}x`} />
                  <div className="rounded-card border border-slate-200 p-2 dark:border-slate-800">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{d.simulation.confLabel}</p>
                    <p
                      className="mt-1 text-xs font-extrabold"
                      style={{ color: result.confidence === 'high' ? '#10b981' : result.confidence === 'medium' ? '#f59e0b' : '#ef4444' }}
                    >
                      {simText(d, `conf_${result.confidence}`)}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {simText(d, result.baseline.kind === 'arps' ? 'baselineKind_arps' : 'baselineKind_flat')}
                      {result.baseline.r2 !== null ? ` · R² ${fmtNum(result.baseline.r2, 3)}` : ''}
                    </p>
                  </div>
                </div>

                <div
                  className={`rounded-card border p-3 ${
                    result.recommendation === 'ok'
                      ? 'border-emerald-500/50 bg-emerald-500/10'
                      : result.recommendation === 'verify'
                        ? 'border-amber-500/50 bg-amber-500/10'
                        : 'border-slate-400/50 bg-slate-500/10'
                  }`}
                >
                  <p className="text-sm font-extrabold">
                    {d.simulation.recTitle}: {simText(d, `rec_${result.recommendation}`)}
                  </p>
                  <p className="mt-1 text-xs opacity-90">{simText(d, `rec_${result.recommendation}_desc`)}</p>
                </div>

                <div>
                  <p className="field-label">{d.simulation.chartTitle}</p>
                  <TrendChart
                    points={chartPoints}
                    series={[
                      { key: 'baseline', label: d.simulation.legendBaseline, color: '#9da3b9' },
                      { key: 'scenario', label: d.simulation.legendScenario, color: CHART_COLORS.arps },
                      { key: 'delta', label: d.simulation.legendDelta, color: SKY },
                    ]}
                    height={200}
                  />
                  <p className="mt-1 text-[11px] text-slate-400">{d.simulation.simForecastLabel}</p>
                </div>

                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      <th className="py-1.5">{d.simulation.tblDays}</th>
                      <th className="py-1.5 text-right">{d.simulation.tblBaseline}</th>
                      <th className="py-1.5 text-right">{d.simulation.tblScenario}</th>
                      <th className="py-1.5 text-right">{d.simulation.tblDelta}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.horizons.map((h) => (
                      <tr key={h.days} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="num py-1.5 font-bold">{h.days}</td>
                        <td className="num py-1.5 text-right">{fmtNum(h.baseline)}</td>
                        <td className="num py-1.5 text-right">{fmtNum(h.scenario)}</td>
                        <td className={`num py-1.5 text-right font-bold ${h.delta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                          {fmtNum(h.delta)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {result.waterSaved !== null && result.waterNew !== null && (
                  <div className="rounded-card border border-sky-300/60 bg-sky-50 p-3 dark:border-sky-500/30 dark:bg-sky-950/30">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-sky-700 dark:text-sky-400">{d.simulation.waterTitle}</p>
                    <p className="mt-1 text-sm">
                      {d.simulation.waterNew}: <span className="num font-bold">{fmtNum(result.waterNew, 1)}</span> · {d.simulation.waterSaved}:{' '}
                      <span className="num font-bold">{fmtNum(Math.max(0, result.waterSaved), 1)}</span>
                    </p>
                  </div>
                )}

                <div>
                  <p className="field-label">{d.simulation.sensTitle}</p>
                  <p className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">{d.simulation.sensDesc}</p>
                  <ul className="space-y-1.5 text-xs">
                    {result.sensitivity.map((s) => (
                      <li key={s.key} className="flex items-center justify-between gap-2">
                        <span className="font-medium">{simText(d, `p_${s.key}`)}</span>
                        <span className="num text-slate-500 dark:text-slate-400">
                          {simText(d, 'sensLow')}: <strong className="text-slate-700 dark:text-slate-200">{fmtNum(s.low, 1)} %</strong> ·{' '}
                          {simText(d, 'sensHigh')}: <strong className="text-slate-700 dark:text-slate-200">{fmtNum(s.high, 1)} %</strong>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <p className="field-label">{d.simulation.notesTitle}</p>
                  <p className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">{d.simulation.notesIntro}</p>
                  <ul className="space-y-1.5 text-xs">
                    {result.notes.map((n, i) => (
                      <li key={`${n.key}-${i}`} className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ background: n.kind === 'critical' ? '#ef4444' : n.kind === 'warning' ? '#f59e0b' : '#9da3b9' }}
                        />
                        <span className={n.kind === 'critical' ? 'text-red-600 dark:text-red-400' : n.kind === 'warning' ? 'text-amber-700 dark:text-amber-400' : ''}>
                          {simText(d, `n_${n.key}`, n.params)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </section>
        </div>
      ) : (
        /* ---------- Reporting tab ---------- */
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <section className="panel p-4 xl:col-span-2" aria-label={d.simulation.repTitle}>
            <h2 className="text-sm font-bold">{d.simulation.repTitle}</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{d.simulation.repSubtitle}</p>
            {!reportReady || !reportInput ? (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">{d.simulation.repEmpty}</p>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-primary" onClick={() => exportSimulationXlsx(reportInput)}>
                    {d.simulation.repXlsx}
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => exportSimulationPdf(reportInput)}>
                    {d.simulation.repPdf}
                  </button>
                </div>
                <div>
                  <p className="field-label">{d.simulation.repPreview}</p>
                  <div className="sim-hero rounded-card p-4">
                    <p className="text-sm font-extrabold">{d.simulation.repSummaryTitle}</p>
                    <p className="mt-1 text-xs opacity-80">
                      {d.simulation.sumWell}: {selectedWell?.id} · {d.simulation.sumMethod}:{' '}
                      {simText(d, `m_${result?.method.id}`)} · {d.simulation.repPeriod}: {simText(d, `horizon_${result?.horizon}`)}
                    </p>
                    <p className="mt-2 text-sm leading-relaxed">{verdictPreview()}</p>
                    <p className="mt-2 text-[11px] opacity-70">{d.simulation.sumDisclaimer}</p>
                  </div>
                </div>
                <div>
                  <p className="field-label">{d.simulation.sumAlerts}</p>
                  {activeAlerts.length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400">{d.simulation.sumAlertsNone}</p>
                  ) : (
                    <ul className="space-y-1 text-xs">
                      {activeAlerts.map((line, i) => (
                        <li key={i} className="num">{line}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="panel p-4" aria-label={d.simulation.sumForecast}>
            <h2 className="text-sm font-bold">{d.simulation.sumForecast}</h2>
            {model?.arps.ok ? (
              <dl className="mt-2 space-y-2 text-sm">
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">{d.forecast.proj7}</dt>
                  <dd className="num font-bold">{fmtNum(arpsDay(model, 7))} BOPD</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">{d.forecast.proj30}</dt>
                  <dd className="num font-bold">{fmtNum(arpsDay(model, 30))} BOPD</dd>
                </div>
                <p className="text-[11px] text-slate-400">{d.simulation.simForecastLabel}</p>
              </dl>
            ) : (
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{d.dashboard.forecastNotReady}</p>
            )}
          </section>
        </div>
      )}
    </div>
  );

  function verdictPreview(): string {
    if (!result) return '';
    const conf = simText(d, `conf_${result.confidence}`);
    return simText(d, `sumVerdict_${result.recommendation}`, { conf });
  }
}

function arpsDay(model: import('../lib/ml/train').WellModels, day: number): number {
  if (!model.arps.ok) return 0;
  return forecastArps(model.arps.model, 30, model.arpsStartT)[day]?.q ?? 0;
}

function ResultCell({ label, value, positive, big = false }: { label: string; value: string; positive?: boolean; big?: boolean }) {
  return (
    <div className="rounded-card border border-slate-200 p-2 dark:border-slate-800">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
      <p className={`num mt-1 font-extrabold ${big ? 'text-2xl' : 'text-lg'} ${positive === undefined ? '' : positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
        {value}
      </p>
    </div>
  );
}
