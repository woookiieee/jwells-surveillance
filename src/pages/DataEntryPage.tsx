// Daily Data Entry form per the KBE / SPU / MOS field report standard.
// Visual selectors (well, depth, lift, gauge class, equipment), automatic
// calculations, and Quick Paste import from a pasted daily report text.

import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState, type FormEvent } from 'react';
import type { DailyRecord, GaugeParam, PressureClass, StockKbe, StockMos, Weather, Well } from '../lib/types';
import {
  availableToLift,
  closingStockKbe,
  closingStockMos,
  grossFluid,
  hydrostaticPsi,
  pipDeltaPsi,
  pressureClassFor,
  psiToBar,
  psiToKpa,
  submergenceM,
  waterCut,
  PRESSURE_CLASS_RANGES,
} from '../lib/calc/production';
import {
  DEPTH_CLASSES,
  EQUIPMENT_KEYS,
  GAUGE_PARAMS,
  GAUGE_PRESETS,
  OPERATION_MODES,
  SHIFTS,
  SLIDER_MAX,
  WEATHERS,
  WELL_STATUSES,
} from '../lib/wells';
import { useI18n } from '../lib/i18n';
import { useAppData } from '../lib/AppDataContext';
import { GaugeIcon, gaugeClassColor } from '../components/ui/GaugeIcon';
import { DepthSection, EquipmentIcon, LiftSchematic } from '../components/ui/Schematics';
import { HelpHint } from '../components/ui/Tooltip';
import { Modal } from '../components/ui/Modal';
import { parseReportText, SAMPLE_REPORT, type ParsedReport } from '../lib/parse/reportParser';

const todayIso = (): string => new Date().toISOString().slice(0, 10);

function emptyRecord(well: Well | null): DailyRecord {
  return {
    well_id: well?.id ?? '',
    date: todayIso(),
    hour: new Date().toTimeString().slice(0, 5),
    shift: 'pagi',
    ambient_temp_c: 30,
    weather: 'cerah',
    bopd: 0,
    bwpd: 0,
    online_hours: 24,
    status: 'production',
    thp_psi: 0,
    cp_psi: 0,
    pip_avg_psi: well?.lift_type === 'esp' ? 0 : null,
    pip_last_psi: well?.lift_type === 'esp' ? 0 : null,
    pdp_psi: null,
    flowline_psi: null,
    esp_hz: well?.lift_type === 'esp' ? 50 : null,
    spm: well?.lift_type === 'srp' ? 7 : null,
    stroke_length_m: well?.lift_type === 'srp' ? 1.5 : null,
    op_mode: 'normal',
    sfl_m: null,
    wfl_m: null,
  };
}

export function DataEntryPage() {
  const { selectedWell, wells, saveDaily, saveWell, snapshot, pushToast } = useAppData();
  const { d, fmtNum } = useI18n();
  const [record, setRecord] = useState<DailyRecord>(() => emptyRecord(selectedWell));
  const [kbe, setKbe] = useState({ opening_stock: 0, oil_production: 0, crude_transfer: 0 });
  const [mos, setMos] = useState({ opening_stock: 0, prod_receipt: 0, lifting_crude: 0, lifting_quantity_total: 0, losses: 0 });
  const [pasteOpen, setPasteOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof DailyRecord>(key: K, value: DailyRecord[K]) =>
    setRecord((r) => ({ ...r, [key]: value }));

  const selectWell = (w: Well) => {
    setRecord((r) => ({
      ...emptyRecord(w),
      date: r.date,
      hour: r.hour,
      shift: r.shift,
      ambient_temp_c: r.ambient_temp_c,
      weather: r.weather,
    }));
  };

  // Automatic calculations (never stored, always derived).
  const bfpd = grossFluid(record.bopd, record.bwpd);
  const wc = waterCut(record.bopd, record.bwpd);
  const pipDelta = pipDeltaPsi(record.pip_avg_psi, record.pip_last_psi);
  const submergence = selectedWell ? submergenceM(selectedWell.pump_depth_m, record.wfl_m) : null;
  const hydro = selectedWell ? hydrostaticPsi(selectedWell.pump_depth_m, record.wfl_m, selectedWell.fluid_gradient_psi_per_m) : null;
  const kbeClosing = closingStockKbe(kbe);
  const mosClosing = closingStockMos(mos);
  const mosAvailable = availableToLift(mos);

  // Carry-over consistency: Opening(n) vs Closing(n-1) from stored data.
  const prevKbe = useMemo(
    () => snapshot?.kbe.filter((s) => s.date < record.date).sort((a, b) => a.date.localeCompare(b.date)).slice(-1)[0] ?? null,
    [snapshot, record.date],
  );
  const prevMos = useMemo(
    () => snapshot?.mos.filter((s) => s.date < record.date).sort((a, b) => a.date.localeCompare(b.date)).slice(-1)[0] ?? null,
    [snapshot, record.date],
  );
  const kbeGap = prevKbe ? Math.abs(kbe.opening_stock - prevKbe.closing_stock) : null;
  const mosGap = prevMos ? Math.abs(mos.opening_stock - prevMos.closing_stock) : null;

  const dayName = useMemo(() => {
    const dt = new Date(`${record.date}T00:00:00`);
    const names = d.common.dayNames.split(', ');
    return Number.isNaN(dt.getTime()) ? '' : names[dt.getDay()];
  }, [record.date, d]);

  const onWellParsed = (wellHint: string | null) => {
    const match = wellHint ? wells.find((w) => w.id === wellHint.toUpperCase()) : null;
    if (match) selectWell(match);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedWell || record.bopd < 0 || record.bwpd < 0) {
      pushToast({ kind: 'warning', message: 'negativeValues' });
      return;
    }
    setSaving(true);
    const prodTotal = record.bopd + record.bwpd === 0 ? kbe.oil_production : record.bopd;
    const ok = await saveDaily(
      { ...record, well_id: selectedWell.id },
      kbe.opening_stock || kbe.oil_production || kbe.crude_transfer
        ? { date: record.date, ...kbe, oil_production: kbe.oil_production || prodTotal }
        : null,
      mos.opening_stock || mos.prod_receipt || mos.lifting_crude
        ? { date: record.date, ...mos, prod_receipt: mos.prod_receipt || prodTotal }
        : null,
    );
    setSaving(false);
    if (ok) {
      setRecord(emptyRecord(selectedWell));
      setKbe({ opening_stock: kbeClosing, oil_production: 0, crude_transfer: 0 });
      setMos({ opening_stock: mosClosing, prod_receipt: 0, lifting_crude: 0, lifting_quantity_total: 0, losses: 0 });
    }
  };

  const sectionCls = 'panel p-4';
  const titleCls = 'mb-3 text-sm font-bold uppercase tracking-wide text-accent-strong dark:text-accent';

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-extrabold">{d.form.title}</h1>
        <button type="button" className="btn-ghost !min-h-0 px-3 py-1.5 text-xs" onClick={() => setPasteOpen(true)}>
          ⎘ {d.paste.button}
        </button>
      </div>

      {/* Well selector + depth + lift + equipment */}
      <div className={sectionCls}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <span className="field-label">
              {d.wells.selectorTitle} <HelpHint content={d.wells.idTooltip} />
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {wells.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => selectWell(w)}
                  aria-pressed={selectedWell?.id === w.id}
                  className={`flex items-center gap-2 rounded border p-2 text-left text-sm transition ${
                    selectedWell?.id === w.id ? 'border-accent bg-accent/10' : 'border-slate-200 dark:border-slate-700 hover:border-accent/60'
                  }`}
                >
                  <DepthSection depthM={w.depth_m} classKey={w.depth_class} size={34} />
                  <span>
                    <span className="block font-bold">{w.id}</span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">{w.location}</span>
                    <span className="num block text-[11px] text-slate-400 dark:text-slate-500">
                      {w.latitude.toFixed(4)}, {w.longitude.toFixed(4)} · {fmtNum(w.depth_m, 0)} m
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className="field-label">
              {d.depth.label} <HelpHint content={d.depth.depthTooltip} />
            </span>
            <div className="flex flex-col gap-1.5">
              {DEPTH_CLASSES.map((dc) => (
                <button
                  key={dc.key}
                  type="button"
                  onClick={() => {
                    if (!selectedWell) return;
                    void saveWell({ ...selectedWell, depth_class: dc.key });
                  }}
                  aria-pressed={selectedWell?.depth_class === dc.key}
                  className={`flex w-full items-center gap-2 rounded border px-2 py-1.5 text-left text-xs transition ${
                    selectedWell?.depth_class === dc.key
                      ? 'border-accent bg-accent/10 font-semibold'
                      : 'border-slate-200 dark:border-slate-700 hover:border-accent/60'
                  }`}
                >
                  <DepthSection depthM={selectedWell?.depth_m ?? 650} classKey={dc.key} size={22} />
                  {d.depth[dc.key]}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {d.depth.autoSet.replace('{depth}', fmtNum(selectedWell?.depth_m ?? 0, 0))}
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div>
            <span className="field-label">{d.lift.label}</span>
            <div className="flex gap-2">
              {(['esp', 'srp'] as const).map((l) => (
                <div
                  key={l}
                  aria-pressed={selectedWell?.lift_type === l}
                  className={`flex flex-1 flex-col items-center rounded border p-2 text-center text-xs ${
                    selectedWell?.lift_type === l ? 'border-accent bg-accent/10' : 'border-slate-200 opacity-60 dark:border-slate-700'
                  }`}
                >
                  <LiftSchematic lift={l} size={52} active={selectedWell?.lift_type === l} />
                  <span className="mt-1 font-semibold">{l === 'esp' ? d.lift.esp : d.lift.srp}</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{l === 'esp' ? d.lift.espTooltip : d.lift.srpTooltip}</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <span className="field-label">{d.equipment.label}</span>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {EQUIPMENT_KEYS.map((eq) => {
                const on = selectedWell?.equipment.includes(eq) ?? false;
                return (
                  <div
                    key={eq}
                    className={`flex items-center gap-1.5 rounded border px-2 py-1.5 text-xs ${on ? 'border-emerald-500/60 bg-emerald-500/10' : 'border-slate-200 opacity-50 dark:border-slate-700'}`}
                    title={d.equipment[`${eq}Tooltip` as keyof typeof d.equipment] as string}
                  >
                    <span className="text-slate-500 dark:text-slate-300">
                      <EquipmentIcon equip={eq} size={20} />
                    </span>
                    <span className="truncate">{d.equipment[eq]}</span>
                    {on && <span aria-hidden="true" className="ml-auto text-emerald-500">✓</span>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Time & environment */}
      <div className={sectionCls}>
        <h2 className={titleCls}>{d.form.sectionEnv}</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
          <div>
            <label className="field-label" htmlFor="f-date">{d.form.date} *</label>
            <input id="f-date" type="date" className="input" value={record.date} onChange={(e) => set('date', e.target.value)} required />
          </div>
          <div>
            <label className="field-label" htmlFor="f-hour">{d.form.hour}</label>
            <input id="f-hour" type="time" className="input" value={record.hour} onChange={(e) => set('hour', e.target.value)} />
          </div>
          <div>
            <span className="field-label">{d.form.day}</span>
            <p className="input bg-slate-50 dark:bg-slate-800/60">{dayName || d.common.na}</p>
          </div>
          <div>
            <label className="field-label" htmlFor="f-shift">{d.form.shift}</label>
            <select id="f-shift" className="input" value={record.shift} onChange={(e) => set('shift', e.target.value as DailyRecord['shift'])}>
              {SHIFTS.map((s) => (
                <option key={s} value={s}>{d.form[`shift_${s}` as keyof typeof d.form] as string}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="f-temp">{d.form.ambient}</label>
            <input id="f-temp" type="number" step="0.1" className="input num" value={record.ambient_temp_c}
              onChange={(e) => set('ambient_temp_c', Number(e.target.value))} />
          </div>
          <div>
            <label className="field-label" htmlFor="f-weather">{d.form.weather}</label>
            <select id="f-weather" className="input" value={record.weather} onChange={(e) => set('weather', e.target.value as Weather)}>
              {WEATHERS.map((w) => (
                <option key={w} value={w}>{d.form[`weather_${w}` as keyof typeof d.form] as string}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Production parameters */}
      <div className={sectionCls}>
        <h2 className={titleCls}>{d.form.sectionProd}</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <NumberField id="f-bopd" label={d.form.bopd} tooltip={d.form.bopdTooltip} value={record.bopd} onChange={(v) => set('bopd', v)} step="0.01" required />
          <NumberField id="f-bwpd" label={d.form.bwpd} tooltip={d.form.bwpdTooltip} value={record.bwpd} onChange={(v) => set('bwpd', v)} step="0.01" required />
          <ReadOnly label={d.form.bfpd} tooltip={d.computed.bfpd} value={fmtNum(bfpd)} />
          <ReadOnly label={d.form.waterCut} tooltip={d.computed.wc} value={`${fmtNum(wc, 1)} %`} />
          <NumberField id="f-hours" label={d.form.onlineHours} tooltip={d.form.onlineHoursTooltip} value={record.online_hours} onChange={(v) => set('online_hours', v)} step="0.5" />
          <div>
            <label className="field-label" htmlFor="f-status">{d.form.wellStatus}</label>
            <select id="f-status" className="input" value={record.status} onChange={(e) => set('status', e.target.value as DailyRecord['status'])}>
              {WELL_STATUSES.map((s) => (
                <option key={s} value={s}>{d.form[`status_${s}` as keyof typeof d.form] as string}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Pressure & pump */}
      <div className={sectionCls}>
        <h2 className={titleCls}>{d.form.sectionPressure}</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {GAUGE_PARAMS.map((param) => {
            const isPip = param === 'pip';
            const value = isPip ? record.pip_avg_psi : (record[`${param}_psi` as keyof DailyRecord] as number | null);
            const label = d.pressure[param as keyof typeof d.pressure] as string;
            const tooltip = d.pressure[`${param}Tooltip` as keyof typeof d.pressure] as string;
            const cls = selectedWell?.gauge_classes[param] ?? 'low';
            const hasValue = isPip ? record.pip_avg_psi !== null : value !== null;
            return (
              <div key={param} className="rounded border border-slate-200 p-3 dark:border-slate-800">
                <div className="mb-2 flex items-center gap-2">
                  <GaugeIcon cls={cls} psi={value ?? undefined} size={30} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1 text-xs font-semibold">
                      <span className="truncate">{label}</span>
                      <HelpHint content={tooltip} />
                    </div>
                    <span className="text-[11px] font-bold" style={{ color: gaugeClassColor[cls] }}>
                      {d.pressure[cls as keyof typeof d.pressure] as string}
                    </span>
                  </div>
                  <label className="sr-only" htmlFor={`gauge-cls-${param}`}>{d.pressure.classLabel}</label>
                  <select
                    id={`gauge-cls-${param}`}
                    className="input !w-auto !px-1.5 !py-1 text-[11px]"
                    value={cls}
                    onChange={(e) => {
                      if (!selectedWell) return;
                      const pc = e.target.value as PressureClass;
                      void saveWell({
                        ...selectedWell,
                        gauge_classes: { ...selectedWell.gauge_classes, [param]: pc },
                      });
                    }}
                  >
                    {(Object.keys(PRESSURE_CLASS_RANGES) as PressureClass[]).map((pc) => (
                      <option key={pc} value={pc}>{d.pressure[pc as keyof typeof d.pressure] as string}</option>
                    ))}
                  </select>
                </div>
                {isPip ? (
                  <div className="grid grid-cols-2 gap-2">
                    <NumberField id="f-pip-avg" label={d.pressure.pip_avg} tooltip={d.pressure.pip_avgTooltip}
                      value={record.pip_avg_psi} onChange={(v) => set('pip_avg_psi', v)} step="1" />
                    <NumberField id="f-pip-last" label={d.pressure.pip_last} tooltip={d.pressure.pip_lastTooltip}
                      value={record.pip_last_psi} onChange={(v) => set('pip_last_psi', v)} step="1" />
                    <div className="col-span-2">
                      <ReadOnly label={d.pressure.pipDelta} tooltip={d.computed.pipDelta}
                        value={pipDelta !== null ? `${pipDelta >= 0 ? '+' : ''}${fmtNum(pipDelta, 1)} Psi` : d.common.na} />
                    </div>
                  </div>
                ) : (
                  <GaugeInput
                    id={`f-${param}`}
                    presets={GAUGE_PRESETS[param]}
                    sliderMax={SLIDER_MAX[param]}
                    value={typeof value === 'number' ? value : null}
                    onChange={(v) =>
                      setRecord((r) => ({ ...r, [`${param}_psi`]: v }) as DailyRecord)
                    }
                    fmtNum={fmtNum}
                    presetsLabel={d.pressure.presets}
                    disabled={!hasValue && param !== 'thp' && param !== 'cp'}
                    enableLabel={d.common.na}
                  />
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {selectedWell?.lift_type === 'esp' ? (
            <div>
              <p className="mb-1 text-xs font-bold text-slate-500 dark:text-slate-400">{d.form.liftInputsEsp}</p>
              <NumberField id="f-hz" label={d.form.espHz} tooltip={d.form.espHzTooltip} value={record.esp_hz ?? 0} onChange={(v) => set('esp_hz', v)} step="0.5" />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <NumberField id="f-spm" label={d.form.spm} tooltip={d.form.spmTooltip} value={record.spm ?? 0} onChange={(v) => set('spm', v)} step="0.1" />
              <NumberField id="f-stroke" label={d.form.strokeLength} tooltip={d.form.strokeLengthTooltip} value={record.stroke_length_m ?? 0} onChange={(v) => set('stroke_length_m', v)} step="0.05" />
            </div>
          )}
          <div>
            <label className="field-label" htmlFor="f-mode">
              {d.form.opMode} <HelpHint content={d.form.opModeTooltip} />
            </label>
            <select id="f-mode" className="input" value={record.op_mode} onChange={(e) => set('op_mode', e.target.value as DailyRecord['op_mode'])}>
              {OPERATION_MODES.map((m) => (
                <option key={m} value={m}>{d.form[`mode_${m}` as keyof typeof d.form] as string}</option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {record.op_mode === 'normal' ? d.form.normalTooltip : record.op_mode === 'rocking' ? d.form.rockingTooltip : d.form.openShutTooltip}
            </p>
          </div>
        </div>
      </div>

      {/* Sonolog */}
      <div className={sectionCls}>
        <h2 className={titleCls}>{d.form.sonologTitle}</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <NumberField id="f-sfl" label={d.form.sfl} tooltip={d.form.sflTooltip} value={record.sfl_m ?? 0} onChange={(v) => set('sfl_m', v)} step="1" />
          <NumberField id="f-wfl" label={d.form.wfl} tooltip={d.form.wflTooltip} value={record.wfl_m ?? 0} onChange={(v) => set('wfl_m', v)} step="1" />
          <ReadOnly label={d.form.submergence} tooltip={d.computed.submergence} value={submergence !== null ? `${fmtNum(submergence, 0)} m` : d.common.na} />
          <ReadOnly label={d.form.hydro} tooltip={d.computed.hydro} value={hydro !== null ? `${fmtNum(hydro, 1)} Psi` : d.common.na} />
        </div>
      </div>

      {/* Stock & lifting */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={sectionCls}>
          <h2 className={titleCls}>
            {d.stock.kbeTitle} <HelpHint content={d.stock.stockTooltip} />
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <NumberField id="f-kbe-open" label={d.stock.openingStock} tooltip={d.computed.closingKbe} value={kbe.opening_stock} onChange={(v) => setKbe((s) => ({ ...s, opening_stock: v }))} step="0.01" unit={d.stock.unit} />
            <NumberField id="f-kbe-prod" label={d.stock.oilProduction} tooltip="" value={kbe.oil_production} onChange={(v) => setKbe((s) => ({ ...s, oil_production: v }))} step="0.01" unit={d.stock.unit} />
            <NumberField id="f-kbe-tr" label={d.stock.crudeTransfer} tooltip="" value={kbe.crude_transfer} onChange={(v) => setKbe((s) => ({ ...s, crude_transfer: v }))} step="0.01" unit={d.stock.unit} />
            <ReadOnly label={d.stock.closingStock} tooltip={d.computed.closingKbe} value={`${fmtNum(kbeClosing)} ${d.stock.unit}`} />
          </div>
          {kbeGap !== null && (
            <p className={`mt-2 text-xs ${kbeGap < 0.01 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {kbeGap < 0.01 ? d.stock.carryOk : d.stock.carryMismatch.replace('{diff}', fmtNum(kbeGap)).replace('{unit}', d.stock.unit)}
            </p>
          )}
        </div>
        <div className={sectionCls}>
          <h2 className={titleCls}>{d.stock.mosTitle}</h2>
          <div className="grid grid-cols-2 gap-3">
            <NumberField id="f-mos-open" label={d.stock.mosOpening} tooltip="" value={mos.opening_stock} onChange={(v) => setMos((s) => ({ ...s, opening_stock: v }))} step="0.01" unit={d.stock.unit} />
            <NumberField id="f-mos-rc" label={d.stock.mosReceipt} tooltip="" value={mos.prod_receipt} onChange={(v) => setMos((s) => ({ ...s, prod_receipt: v }))} step="0.01" unit={d.stock.unit} />
            <NumberField id="f-mos-lift" label={d.stock.mosLifting} tooltip="" value={mos.lifting_crude} onChange={(v) => setMos((s) => ({ ...s, lifting_crude: v }))} step="0.01" unit={d.stock.unit} />
            <NumberField id="f-mos-loss" label={d.stock.mosLosses} tooltip="" value={mos.losses} onChange={(v) => setMos((s) => ({ ...s, losses: v }))} step="0.01" unit={d.stock.unit} />
            <NumberField id="f-mos-total" label={d.stock.mosLiftingTotal} tooltip="" value={mos.lifting_quantity_total} onChange={(v) => setMos((s) => ({ ...s, lifting_quantity_total: v }))} step="0.01" unit={d.stock.unit} />
            <ReadOnly label={d.stock.mosAvailable} tooltip={d.computed.availableMos} value={`${fmtNum(mosAvailable)} ${d.stock.unit}`} />
            <ReadOnly label={d.stock.mosClosing} tooltip={d.computed.closingMos} value={`${fmtNum(mosClosing)} ${d.stock.unit}`} />
          </div>
          {mosGap !== null && (
            <p className={`mt-2 text-xs ${mosGap < 0.01 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {mosGap < 0.01 ? d.stock.carryOk : d.stock.carryMismatch.replace('{diff}', fmtNum(mosGap)).replace('{unit}', d.stock.unit)}
            </p>
          )}
        </div>
      </div>

      <div className="flex justify-end">
        <button type="submit" className="btn-primary min-w-[180px]" disabled={saving || !selectedWell}>
          {saving ? d.common.saving : d.common.save}
        </button>
      </div>

      <QuickPasteModal
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        onParsed={(parsed) => {
          // Switch well first (it resets the record), then overlay parsed values.
          onWellParsed(parsed.wellHint);
          applyParsed(parsed, setRecord, setKbe, setMos);
          setPasteOpen(false);
        }}
      />
    </form>
  );
}

function NumberField({
  id, label, tooltip, value, onChange, step = '1', unit, required = false,
}: {
  id: string;
  label: string;
  tooltip: string;
  value: number | null;
  onChange: (v: number) => void;
  step?: string;
  unit?: string;
  required?: boolean;
}) {
  return (
    <div>
      <label className="field-label" htmlFor={id}>
        {label} {unit && <span className="font-normal normal-case text-slate-400">({unit})</span>}
        {tooltip && <HelpHint content={tooltip} />}
        {required && <span className="text-red-500">*</span>}
      </label>
      <input
        id={id}
        type="number"
        step={step}
        className="input num"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))}
      />
    </div>
  );
}

function ReadOnly({ label, value, tooltip }: { label: string; value: string; tooltip: string }) {
  return (
    <div>
      <span className="field-label">
        {label}
        {tooltip && <HelpHint content={tooltip} />}
      </span>
      <p className="input num border-dashed bg-slate-50 font-bold dark:bg-slate-800/60">{value}</p>
    </div>
  );
}

// Presets + slider + numeric input with live Bar/kPa conversion.
function GaugeInput({
  id, presets, sliderMax, value, onChange, fmtNum, presetsLabel, disabled,
}: {
  id: string;
  presets: number[];
  sliderMax: number;
  value: number | null;
  onChange: (v: number) => void;
  fmtNum: (v: number, d?: number) => string;
  presetsLabel: string;
  disabled: boolean;
  enableLabel?: string;
}) {
  const { d } = useI18n();
  const psi = value ?? 0;
  return (
    <div className={disabled ? 'pointer-events-none opacity-50' : ''}>
      <div className="flex flex-wrap gap-1">
        {presets.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            className={`num rounded border px-1.5 py-0.5 text-[11px] ${
              value === p ? 'border-accent bg-accent/20 font-bold' : 'border-slate-300 dark:border-slate-600 hover:border-accent/60'
            }`}
          >
            {p}
          </button>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <input
          type="range"
          min={0}
          max={sliderMax}
          step={1}
          value={psi}
          aria-label={`${id}-slider`}
          className="h-2 flex-1 accent-amber-500"
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <input
          id={id}
          type="number"
          className="input num !w-24"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))}
        />
      </div>
      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
        {d.pressure.conversions.replace('{bar}', fmtNum(psiToBar(psi), 2)).replace('{kpa}', fmtNum(psiToKpa(psi), 1))}
      </p>
      <p className="text-[11px] text-slate-400">{presetsLabel}</p>
    </div>
  );
}

function applyParsed(
  parsed: ParsedReport,
  setRecord: (fn: (r: DailyRecord) => DailyRecord) => void,
  setKbe: (fn: (s: { opening_stock: number; oil_production: number; crude_transfer: number }) => { opening_stock: number; oil_production: number; crude_transfer: number }) => void,
  setMos: (fn: (s: { opening_stock: number; prod_receipt: number; lifting_crude: number; lifting_quantity_total: number; losses: number }) => { opening_stock: number; prod_receipt: number; lifting_crude: number; lifting_quantity_total: number; losses: number }) => void,
): void {
  const { daily, kbe, mos, date } = parsed;
  setRecord((r) => ({ ...r, ...daily, ...(date ? { date } : {}) }));
  const hasKbe = kbe.opening_stock !== undefined || kbe.oil_production !== undefined || kbe.crude_transfer !== undefined;
  if (hasKbe) {
    setKbe((s) => ({
      opening_stock: kbe.opening_stock ?? s.opening_stock,
      oil_production: kbe.oil_production ?? s.oil_production,
      crude_transfer: kbe.crude_transfer ?? s.crude_transfer,
    }));
  }
  const hasMos = mos.opening_stock !== undefined || mos.prod_receipt !== undefined || mos.lifting_crude !== undefined || mos.losses !== undefined;
  if (hasMos) {
    setMos((s) => ({
      opening_stock: mos.opening_stock ?? s.opening_stock,
      prod_receipt: mos.prod_receipt ?? s.prod_receipt,
      lifting_crude: mos.lifting_crude ?? s.lifting_crude,
      lifting_quantity_total: mos.lifting_quantity_total ?? s.lifting_quantity_total,
      losses: mos.losses ?? s.losses,
    }));
  }
}

function QuickPasteModal({
  open, onClose, onParsed,
}: {
  open: boolean;
  onClose: () => void;
  onParsed: (p: ParsedReport) => void;
}) {
  const { d, t } = useI18n();
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<ParsedReport | null>(null);

  const runParse = () => {
    const res = parseReportText(text);
    setParsed(res);
  };

  return (
    <Modal open={open} onClose={onClose} title={d.paste.title} wide>
      <p className="mb-2 text-sm text-slate-500 dark:text-slate-400">{d.paste.description}</p>
      <textarea
        className="input h-56 font-mono text-xs"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={d.paste.placeholder}
        aria-label={d.paste.title}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary !min-h-0 px-3 py-1.5 text-xs" onClick={runParse} disabled={!text.trim()}>
          {d.paste.parse}
        </button>
        <button type="button" className="btn-ghost !min-h-0 px-3 py-1.5 text-xs" onClick={() => setText(SAMPLE_REPORT)}>
          {d.paste.sample}
        </button>
        {parsed && (
          <AnimatePresence>
            <motion.span
              initial={false}
              animate={{ opacity: 1 }}
              className="text-xs font-semibold text-emerald-600 dark:text-emerald-400"
            >
              {parsed.matched.length === 0 ? d.paste.parsedNone : t(d.paste.parsedSummary, { count: parsed.matched.length })}
            </motion.span>
          </AnimatePresence>
        )}
        {parsed && parsed.matched.length > 0 && (
          <button type="button" className="btn-primary ml-auto !min-h-0 px-3 py-1.5 text-xs" onClick={() => onParsed(parsed)}>
            {d.paste.apply}
          </button>
        )}
      </div>
      {parsed && parsed.matched.length > 0 && (
        <ul className="mt-2 max-h-32 overflow-y-auto rounded border border-slate-200 p-2 text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
          {parsed.matched.map((m, i) => (
            <li key={i} className="num">✓ {m}</li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
