// Daily Data Entry form per the KBE / SPU / MOS field report standard.
// Visual selectors (well, depth, lift, gauge class, equipment), automatic
// calculations, and Quick Paste import from a pasted daily report text.

import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type {
  DailyRecord,
  EquipmentKey,
  FacilityKey,
  GaugeParam,
  GaugeReading,
  LiftType,
  PowerSource,
  PressureClass,
  PressureReadings,
  StockTank,
  Weather,
  Well,
} from '../lib/types';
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
  LIFT_TYPES,
  OPERATION_MODES,
  SHIFTS,
  SLIDER_MAX,
  WEATHERS,
  WELL_STATUSES,
} from '../lib/wells';
import { FACILITIES } from '../lib/facilities';
import { useI18n } from '../lib/i18n';
import { useAppData } from '../lib/AppDataContext';
import { GaugeIcon, gaugeClassColor } from '../components/ui/GaugeIcon';
import { DepthSection, EquipmentIcon, LiftSchematic } from '../components/ui/Schematics';
import { HelpHint } from '../components/ui/Tooltip';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/PageHeader';
import { PageLegend } from '../components/PageLegend';
import { parseReportText, SAMPLE_REPORT, type ParsedReport } from '../lib/parse/reportParser';

const todayIso = (): string => new Date().toISOString().slice(0, 10);

// Pump-specific inputs follow the well's lift type, as on a fresh record.
// PIP is never prefilled with 0: it stays "not measured" until the report
// carries a value or the sonolog estimate is applied.
function liftDefaults(
  lift: LiftType | undefined,
): Pick<DailyRecord, 'pip_avg_psi' | 'pip_last_psi' | 'esp_hz' | 'spm' | 'stroke_length_m'> {
  return {
    pip_avg_psi: null,
    pip_last_psi: null,
    esp_hz: lift === 'esp' ? 50 : null,
    spm: lift === 'ssp' ? 7 : null,
    stroke_length_m: lift === 'ssp' ? 1.5 : null,
  };
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

const readingsAvg = (list: GaugeReading[]): number | null =>
  list.length ? round2(list.reduce((a, r) => a + r.value, 0) / list.length) : null;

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
    pdp_psi: null,
    flowline_psi: null,
    op_mode: 'normal',
    sfl_m: null,
    wfl_m: null,
    ...liftDefaults(well?.lift_type),
  };
}

type TankInput = Pick<
  StockTank,
  'opening_stock' | 'prod_receipt' | 'lifting_crude' | 'lifting_quantity_total' | 'losses'
>;

const emptyTank = (): TankInput => ({
  opening_stock: 0,
  prod_receipt: 0,
  lifting_crude: 0,
  lifting_quantity_total: 0,
  losses: 0,
});

type Tanks = Record<FacilityKey, TankInput>;

// Carry-over consistency: Opening(n+1) must equal Closing(n), so compare with
// the latest stored row strictly before the form date.
const lastBefore = <T extends { date: string }>(rows: T[] | undefined, date: string): T | null =>
  rows?.filter((s) => s.date < date).sort((a, b) => a.date.localeCompare(b.date)).slice(-1)[0] ?? null;

const carryGap = (prev: { closing_stock: number } | null, opening: number): number | null =>
  prev ? Math.abs(opening - prev.closing_stock) : null;

const sectionCls = 'panel p-4';
const titleCls = 'mb-3 text-sm font-bold uppercase tracking-wide text-accent-strong dark:text-accent';

export function DataEntryPage() {
  const { selectedWell, setSelectedWellId, wells, saveDaily, saveWell, snapshot, pushToast } = useAppData();
  const { d, t, fmtNum, fmtDate } = useI18n();
  const [record, setRecord] = useState<DailyRecord>(() => emptyRecord(selectedWell));
  const [readings, setReadings] = useState<PressureReadings>({});
  const [kbe, setKbe] = useState({ opening_stock: 0, oil_production: 0, crude_transfer: 0 });
  const [tanks, setTanks] = useState<Tanks>(() => ({ mos: emptyTank(), cpa: emptyTank() }));
  const [pasteOpen, setPasteOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Same-day reports are EDITED, never duplicated: when the (well, date) pair
  // already has a stored record, the form loads it and saving upserts it.
  const loadedKeyRef = useRef('');
  useEffect(() => {
    if (!selectedWell || !snapshot) return;
    const key = `${selectedWell.id}|${record.date}`;
    if (loadedKeyRef.current === key) return;
    loadedKeyRef.current = key;
    const existing = snapshot.daily.find(
      (r) => r.well_id === selectedWell.id && r.date === record.date,
    );
    if (existing) {
      setRecord({ ...existing });
      setReadings(existing.pressure_readings ?? {});
    } else {
      setRecord((r) => ({
        ...emptyRecord(selectedWell),
        date: r.date,
        hour: r.hour,
        shift: r.shift,
        ambient_temp_c: r.ambient_temp_c,
        weather: r.weather,
      }));
      setReadings({});
    }
    // Only reload when the (well, date) pair changes; typing must not clobber.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedWell, record.date, snapshot]);

  const set = <K extends keyof DailyRecord>(key: K, value: DailyRecord[K]) =>
    setRecord((r) => ({ ...r, [key]: value }));

  const setTank = (key: FacilityKey, patch: Partial<TankInput>) =>
    setTanks((cur) => ({ ...cur, [key]: { ...cur[key], ...patch } }));

  // Optional pressure readings (PDP, flowline) can be switched on and off per
  // record: null means "not measured".
  const setParam = (param: GaugeParam, value: number | null) =>
    setRecord((r) => ({ ...r, [`${param}_psi`]: value }) as DailyRecord);

  const selectWell = (w: Well) => {
    // The selected well is app-wide state: the form, the other pages and the
    // save path all follow it. Without this the card never highlighted and the
    // record was saved under the previously selected well.
    setSelectedWellId(w.id);
    setRecord((r) => ({
      ...emptyRecord(w),
      date: r.date,
      hour: r.hour,
      shift: r.shift,
      ambient_temp_c: r.ambient_temp_c,
      weather: r.weather,
    }));
  };

  // Well master data: every control below saves the well right away.
  const toggleEquipment = (eq: EquipmentKey) => {
    if (!selectedWell) return;
    const equipment = selectedWell.equipment.includes(eq)
      ? selectedWell.equipment.filter((e) => e !== eq)
      : [...selectedWell.equipment, eq];
    void saveWell({ ...selectedWell, equipment });
  };

  const selectLift = (lift: LiftType) => {
    if (!selectedWell || selectedWell.lift_type === lift) return;
    // The pump inputs follow the new lift type; put them back if the save fails.
    const previous = selectedWell.lift_type;
    setRecord((r) => ({ ...r, ...liftDefaults(lift) }));
    void saveWell({ ...selectedWell, lift_type: lift }).then((ok) => {
      if (!ok) setRecord((r) => ({ ...r, ...liftDefaults(previous) }));
    });
  };

  const POWER_OPTIONS: PowerSource[] = ['diesel', 'gas', 'pln'];
  const selectPower = (ps: PowerSource) => {
    if (!selectedWell) return;
    const next = selectedWell.power_source === ps ? null : ps;
    void saveWell({ ...selectedWell, power_source: next });
  };

  // Automatic calculations (never stored, always derived).
  const bfpd = grossFluid(record.bopd, record.bwpd);
  const wc = waterCut(record.bopd, record.bwpd);
  const pipDelta = pipDeltaPsi(record.pip_avg_psi, record.pip_last_psi);
  const submergence = selectedWell ? submergenceM(selectedWell.pump_depth_m, record.wfl_m) : null;
  const hydro = selectedWell ? hydrostaticPsi(selectedWell.pump_depth_m, record.wfl_m, selectedWell.fluid_gradient_psi_per_m) : null;
  const kbeClosing = closingStockKbe(kbe);

  const carry = useMemo(
    () => ({
      kbe: carryGap(lastBefore(snapshot?.kbe, record.date), kbe.opening_stock),
      mos: carryGap(lastBefore(snapshot?.mos, record.date), tanks.mos.opening_stock),
      cpa: carryGap(lastBefore(snapshot?.cpa, record.date), tanks.cpa.opening_stock),
    }),
    [snapshot, record.date, kbe.opening_stock, tanks.mos.opening_stock, tanks.cpa.opening_stock],
  );

  // CPA Mudi joined after the first schema run; until that is applied the card
  // explains itself instead of failing on save.
  const cpaReady = snapshot?.cpaReady ?? true;

  const dayName = useMemo(() => {
    const dt = new Date(`${record.date}T00:00:00`);
    const names = d.common.dayNames.split(', ');
    return Number.isNaN(dt.getTime()) ? '' : names[dt.getDay()];
  }, [record.date, d]);

  const onWellParsed = (wellHint: string | null) => {
    const match = wellHint ? wells.find((w) => w.id === wellHint.toUpperCase()) : null;
    if (match) selectWell(match);
  };

  // Per-reading list for one gauge param: several Psi readings per day, the
  // daily record stores the average.
  const addReading = (param: GaugeParam) => {
    setReadings((cur) => {
      const list = cur[param] ?? [];
      const lastVal = list.length
        ? list[list.length - 1].value
        : param === 'pip'
          ? record.pip_avg_psi
          : (record[`${param}_psi` as keyof DailyRecord] as number | null) ?? 0;
      return { ...cur, [param]: [...list, { time: record.hour, value: lastVal }] };
    });
  };
  const updateReading = (param: GaugeParam, idx: number, time: string, value: number) =>
    setReadings((cur) => ({
      ...cur,
      [param]: (cur[param] ?? []).map((r, i) => (i === idx ? { time, value } : r)),
    }));
  const removeReading = (param: GaugeParam, idx: number) =>
    setReadings((cur) => ({ ...cur, [param]: (cur[param] ?? []).filter((_, i) => i !== idx) }));
  const clearReadingList = (param: GaugeParam) =>
    setReadings((cur) => ({ ...cur, [param]: [] }));

  const editingExisting = useMemo(
    () =>
      snapshot?.daily.some(
        (r) => r.well_id === selectedWell?.id && r.date === record.date,
      ) ?? false,
    [snapshot, selectedWell, record.date],
  );

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedWell || record.bopd < 0 || record.bwpd < 0) {
      pushToast({ kind: 'warning', message: 'negativeValues' });
      return;
    }
    setSaving(true);
    // Collapse the day's readings into averages: the stored record keeps the
    // daily average, the reading list is preserved for the record's history.
    const effRecord: DailyRecord = { ...record, well_id: selectedWell.id };
    (['thp', 'cp', 'pdp', 'flowline'] as const).forEach((p) => {
      const avg = readingsAvg(readings[p] ?? []);
      if (avg !== null) (effRecord as unknown as Record<string, unknown>)[`${p}_psi`] = avg;
    });
    const pipList = readings.pip ?? [];
    if (pipList.length > 0) {
      effRecord.pip_avg_psi = readingsAvg(pipList);
      effRecord.pip_last_psi = pipList[pipList.length - 1].value;
    }
    effRecord.pressure_readings = Object.fromEntries(
      Object.entries(readings).filter(([, l]) => (l?.length ?? 0) > 0),
    );
    const prodTotal = effRecord.bopd + effRecord.bwpd === 0 ? kbe.oil_production : effRecord.bopd;
    const mos = tanks.mos;
    const cpa = tanks.cpa;
    const cpaFilled = Boolean(cpa.opening_stock || cpa.prod_receipt || cpa.lifting_crude);
    const ok = await saveDaily(
      effRecord,
      kbe.opening_stock || kbe.oil_production || kbe.crude_transfer
        ? { date: record.date, ...kbe, oil_production: kbe.oil_production || prodTotal }
        : null,
      mos.opening_stock || mos.prod_receipt || mos.lifting_crude
        ? {
            date: record.date,
            ...mos,
            // The receipt defaults to the day's oil only while CPA Mudi is empty;
            // once a report names CPA, the split must be typed in.
            prod_receipt: mos.prod_receipt || (cpaFilled ? 0 : prodTotal),
          }
        : null,
      // CPA Mudi is saved only when the report carries it, and its receipt is
      // never defaulted because the day's oil may already be booked on MOS.
      cpaFilled ? { date: record.date, ...cpa } : null,
    );
    setSaving(false);
    if (ok) {
      // Stay on the saved report (edit mode) instead of wiping the form: the
      // same day is edited further, never duplicated.
      setRecord({ ...effRecord });
      loadedKeyRef.current = `${selectedWell.id}|${record.date}`;
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4 rise-list">
      <PageHeader
        title={d.form.title}
        right={
          <button type="button" className="chip min-h-[40px] rounded-full border border-slate-200 bg-slate-100 px-4 text-xs font-bold dark:border-slate-700 dark:bg-slate-900/70" onClick={() => setPasteOpen(true)}>
            ⎘ {d.paste.button}
          </button>
        }
      />

      {/* Same-day reports are edited, never duplicated (feedback: no double data). */}
      {selectedWell && (
        <p
          role="status"
          className={`rounded border px-3 py-2 text-xs ${
            editingExisting
              ? 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {editingExisting
            ? t(d.form.editExisting, { date: fmtDate(record.date), well: selectedWell.id })
            : t(d.form.newReport, { date: fmtDate(record.date), well: selectedWell.id })}
        </p>
      )}

      <PageLegend page="entry" />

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
              {LIFT_TYPES.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => selectLift(l)}
                  aria-pressed={selectedWell?.lift_type === l}
                  disabled={!selectedWell}
                  className={`flex flex-1 flex-col items-center rounded border p-2 text-center text-xs transition ${
                    selectedWell?.lift_type === l
                      ? 'border-accent bg-accent/10'
                      : 'border-slate-200 opacity-70 hover:border-accent/60 hover:opacity-100 dark:border-slate-700'
                  }`}
                >
                  <LiftSchematic lift={l} size={52} active={selectedWell?.lift_type === l} />
                  <span className="mt-1 font-semibold">{d.lift[l]}</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{d.lift[`${l}Tooltip` as keyof typeof d.lift] as string}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className="field-label">{d.equipment.label}</span>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {EQUIPMENT_KEYS.map((eq) => {
                const on = selectedWell?.equipment.includes(eq) ?? false;
                return (
                  <button
                    key={eq}
                    type="button"
                    onClick={() => toggleEquipment(eq)}
                    aria-pressed={on}
                    disabled={!selectedWell}
                    title={d.equipment[`${eq}Tooltip` as keyof typeof d.equipment] as string}
                    className={`flex min-h-[40px] items-center gap-1.5 rounded border px-2 py-1.5 text-left text-xs transition ${
                      on
                        ? 'border-emerald-500/60 bg-emerald-500/10'
                        : 'border-slate-200 opacity-60 hover:border-emerald-500/50 hover:opacity-100 dark:border-slate-700'
                    }`}
                  >
                    <span className="text-slate-500 dark:text-slate-300">
                      <EquipmentIcon equip={eq} size={20} />
                    </span>
                    <span className="truncate">{d.equipment[eq]}</span>
                    {on && <span aria-hidden="true" className="ml-auto text-emerald-500">✓</span>}
                  </button>
                );
              })}
            </div>
            <div className="mt-3">
              <span className="field-label">
                {d.wells.powerLabel} <HelpHint content={d.wells.powerTooltip} />
              </span>
              <div className="flex flex-wrap gap-1.5">
                {POWER_OPTIONS.map((ps) => {
                  const on = selectedWell?.power_source === ps;
                  return (
                    <button
                      key={ps}
                      type="button"
                      onClick={() => selectPower(ps)}
                      aria-pressed={on}
                      disabled={!selectedWell}
                      className={`min-h-[36px] rounded-full border px-3 text-xs font-semibold transition ${
                        on
                          ? 'border-accent bg-accent/15 text-accent-strong dark:text-accent'
                          : 'border-slate-200 text-slate-600 hover:border-accent/50 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {d.wells[`power_${ps}` as keyof typeof d.wells] as string}
                    </button>
                  );
                })}
              </div>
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
            // THP and CP are always measured; the optional readings start
            // switched off and are switched on explicitly.
            const optional = param !== 'thp' && param !== 'cp';
            const active = value !== null;
            const list = readings[param] ?? [];
            const listAvg = readingsAvg(list);
            return (
              <div key={param} className="rounded border border-slate-200 p-3 dark:border-slate-800">
                <div className="mb-2 flex items-center gap-2">
                  <GaugeIcon cls={cls} psi={(listAvg ?? value) ?? undefined} size={30} />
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
                {/* Small "+" sits right under the pressure-class dropdown (user
                    feedback): log another Psi reading; the day stores the average. */}
                <div className="mb-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => addReading(param)}
                    aria-label={`${d.form.addReading} - ${label}`}
                    title={d.form.readingsHint}
                    className="flex h-6 items-center gap-0.5 rounded-full border border-accent/60 px-2 text-[11px] font-bold leading-none text-accent-strong transition hover:bg-accent/15 dark:text-accent"
                  >
                    <span aria-hidden="true">+</span>
                    <span className="font-semibold">{d.form.addReadingShort}</span>
                  </button>
                </div>
                {list.length > 0 && (
                  <div className="mb-2 rounded border border-accent/40 bg-accent/5 p-2">
                    <p className="mb-1 text-[11px] font-bold text-accent-strong dark:text-accent">
                      {t(d.form.readingsTitle, { n: list.length })}
                    </p>
                    <ul className="space-y-1">
                      {list.map((rd, i) => (
                        <li key={i} className="flex items-center gap-1.5">
                          <input
                            type="time"
                            className="input num !w-[5.2rem] !px-1.5 !py-1 text-[11px]"
                            value={rd.time}
                            aria-label={`${label} · ${d.form.hour} ${i + 1}`}
                            onChange={(e) => updateReading(param, i, e.target.value, rd.value)}
                          />
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            className="input num !w-20 !px-1.5 !py-1 text-[11px]"
                            value={rd.value}
                            aria-label={`${label} Psi ${i + 1}`}
                            onChange={(e) => updateReading(param, i, rd.time, e.target.value === '' ? 0 : Number(e.target.value))}
                          />
                          <span className="text-[10px] text-slate-400">{d.common.psi}</span>
                          <button
                            type="button"
                            className="ml-auto min-h-[28px] px-1 text-xs text-slate-400 hover:text-red-500"
                            aria-label={`${d.common.delete} ${label} ${i + 1}`}
                            onClick={() => removeReading(param, i)}
                          >
                            ✕
                          </button>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      {t(d.form.readingAvg, { n: list.length })}:{' '}
                      <span className="num">{fmtNum(listAvg ?? 0, 2)} {d.common.psi}</span>
                    </p>
                    <button
                      type="button"
                      className="mt-1 text-[11px] text-slate-500 underline-offset-2 hover:text-accent hover:underline dark:text-slate-400"
                      onClick={() => clearReadingList(param)}
                    >
                      {d.form.clearReadings}
                    </button>
                  </div>
                )}
                {isPip ? (
                  <div className="grid grid-cols-2 gap-2">
                    {list.length > 0 ? (
                      <>
                        <ReadOnly label={d.pressure.pip_avg} tooltip={d.pressure.pip_avgTooltip}
                          value={`${fmtNum(record.pip_avg_psi ?? listAvg ?? 0, 2)} ${d.common.psi}`} />
                        <ReadOnly label={d.pressure.pip_last} tooltip={d.pressure.pip_lastTooltip}
                          value={`${fmtNum(record.pip_last_psi ?? list[list.length - 1].value, 2)} ${d.common.psi}`} />
                      </>
                    ) : (
                      <>
                        <NumberFieldNull id="f-pip-avg" label={d.pressure.pip_avg} tooltip={d.pressure.pip_avgTooltip}
                          value={record.pip_avg_psi} onChange={(v) => set('pip_avg_psi', v)} step="0.1" />
                        <NumberFieldNull id="f-pip-last" label={d.pressure.pip_last} tooltip={d.pressure.pip_lastTooltip}
                          value={record.pip_last_psi} onChange={(v) => set('pip_last_psi', v)} step="0.1" />
                      </>
                    )}
                    <div className="col-span-2">
                      <ReadOnly label={d.pressure.pipDelta} tooltip={d.computed.pipDelta}
                        value={pipDelta !== null ? `${pipDelta >= 0 ? '+' : ''}${fmtNum(pipDelta, 1)} Psi` : d.common.na} />
                    </div>
                    {/* PIP must never sit at a fake 0: offer the sonolog estimate */}
                    {hydro !== null && hydro > 0 && (
                      <button
                        type="button"
                        className="col-span-2 rounded border border-dashed border-accent/60 px-2 py-1.5 text-left text-[11px] text-accent-strong transition hover:bg-accent/10 dark:text-accent"
                        title={d.form.pipEstHelp}
                        onClick={() => {
                          set('pip_avg_psi', round2(hydro));
                          if (record.pip_last_psi === null) set('pip_last_psi', round2(hydro));
                        }}
                      >
                        {t(d.form.useSonologEstimate, { v: fmtNum(hydro, 1) })}
                      </button>
                    )}
                    {record.pip_avg_psi === null && list.length === 0 && (
                      <p className="col-span-2 text-[11px] text-slate-500 dark:text-slate-400">{d.form.pipNaHint}</p>
                    )}
                  </div>
                ) : list.length > 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t(d.form.readingAvg, { n: list.length })}: <span className="num font-bold">{fmtNum(listAvg ?? 0, 2)} {d.common.psi}</span>
                  </p>
                ) : active ? (
                  <GaugeInput
                    id={`f-${param}`}
                    presets={GAUGE_PRESETS[param]}
                    sliderMax={SLIDER_MAX[param]}
                    value={value as number}
                    onChange={(v) => setParam(param, v)}
                    fmtNum={fmtNum}
                    presetsLabel={d.pressure.presets}
                    onClear={optional ? () => setParam(param, null) : undefined}
                    clearLabel={d.pressure.notMeasured}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setParam(param, 0)}
                    className="w-full rounded border border-dashed border-slate-300 px-2 py-2 text-xs text-slate-500 hover:border-accent/60 hover:text-accent dark:border-slate-600 dark:text-slate-400"
                  >
                    {d.pressure.notMeasured} · {d.pressure.enableInput}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {(selectedWell?.lift_type === 'esp' || selectedWell?.lift_type === 'ssp') && (
            <div>
              <p className="mb-1 text-xs font-bold text-slate-500 dark:text-slate-400">
                {selectedWell.lift_type === 'esp' ? d.form.liftInputsEsp : d.form.liftInputsSsp}
              </p>
              <NumberField id="f-hz" label={d.form.espHz} tooltip={d.form.espHzTooltip} value={record.esp_hz ?? 0} onChange={(v) => set('esp_hz', v)} step="0.5" />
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
          <NumberFieldNull id="f-sfl" label={d.form.sfl} tooltip={d.form.sflTooltip} value={record.sfl_m} onChange={(v) => set('sfl_m', v)} step="1" />
          <NumberFieldNull id="f-wfl" label={d.form.wfl} tooltip={d.form.wflTooltip} value={record.wfl_m} onChange={(v) => set('wfl_m', v)} step="1" />
          <ReadOnly label={d.form.submergence} tooltip={d.computed.submergence} value={submergence !== null ? `${fmtNum(submergence, 0)} m` : d.common.na} />
          <ReadOnly label={d.form.hydro} tooltip={d.computed.hydro} value={hydro !== null ? `${fmtNum(hydro, 1)} Psi` : d.common.na} />
        </div>
      </div>

      {/* Stock & lifting: SPU KBE, then one card per storage facility */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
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
          <CarryNote gap={carry.kbe} />
        </div>
        {FACILITIES.map((f) => (
          <StockTankCard
            key={f.key}
            idPrefix={`f-${f.key}`}
            title={d.stock[f.titleKey]}
            value={tanks[f.snapshotKey]}
            onChange={(patch) => setTank(f.key, patch)}
            gap={carry[f.key]}
            disabled={f.key === 'cpa' && !cpaReady}
            notReadyNote={f.key === 'cpa' && !cpaReady ? d.stock.cpaNotReady : undefined}
          />
        ))}
      </div>

      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-slate-400">{d.form.readingsHint}</p>
        <button type="submit" className="btn-primary min-w-[180px]" disabled={saving || !selectedWell}>
          {saving
            ? editingExisting ? d.form.updating : d.common.saving
            : editingExisting ? d.form.update : d.common.save}
        </button>
      </div>

      <QuickPasteModal
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        onParsed={(parsed) => {
          // Switch well first (it resets the record), then overlay parsed values.
          onWellParsed(parsed.wellHint);
          applyParsed(parsed, setRecord, setKbe, setTanks);
          // Keep the loader from clobbering pasted values with stored ones.
          const parsedWell = parsed.wellHint ? wells.find((w) => w.id === parsed.wellHint?.toUpperCase()) : undefined;
          const targetWell = parsedWell?.id ?? selectedWell?.id ?? '';
          loadedKeyRef.current = `${targetWell}|${parsed.date ?? record.date}`;
          // Pasted direct values replace per-reading lists for those gauges.
          const pd = parsed.daily;
          setReadings((cur) => ({
            ...cur,
            ...(pd.thp_psi !== undefined ? { thp: [] } : {}),
            ...(pd.cp_psi !== undefined ? { cp: [] } : {}),
            ...(pd.pip_avg_psi !== undefined ? { pip: [] } : {}),
            ...(pd.pdp_psi !== undefined ? { pdp: [] } : {}),
            ...(pd.flowline_psi !== undefined ? { flowline: [] } : {}),
          }));
          setPasteOpen(false);
        }}
      />
    </form>
  );
}

// One storage / lifting facility (MOS Menggung, CPA Mudi). Closing stock and
// available-to-lift are always derived from the mass balance, never typed.
function StockTankCard({
  idPrefix, title, value, onChange, gap, disabled, notReadyNote,
}: {
  idPrefix: string;
  title: string;
  value: TankInput;
  onChange: (patch: Partial<TankInput>) => void;
  gap: number | null;
  disabled: boolean;
  notReadyNote?: string;
}) {
  const { d, fmtNum } = useI18n();
  const field = (key: keyof TankInput, label: string) => (
    <NumberField
      id={`${idPrefix}-${key}`}
      label={label}
      tooltip=""
      value={value[key]}
      onChange={(v) => onChange({ [key]: v })}
      step="0.01"
      unit={d.stock.unit}
    />
  );
  return (
    <div className={sectionCls}>
      <h2 className={titleCls}>{title}</h2>
      {notReadyNote && (
        <p className="mb-3 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-300">
          {notReadyNote}
        </p>
      )}
      <fieldset disabled={disabled} className="m-0 min-w-0 border-0 p-0 disabled:opacity-60">
        <div className="grid grid-cols-2 gap-3">
          {field('opening_stock', d.stock.mosOpening)}
          {field('prod_receipt', d.stock.mosReceipt)}
          {field('lifting_crude', d.stock.mosLifting)}
          {field('losses', d.stock.mosLosses)}
          {field('lifting_quantity_total', d.stock.mosLiftingTotal)}
          <ReadOnly label={d.stock.mosAvailable} tooltip={d.computed.availableMos} value={`${fmtNum(availableToLift(value))} ${d.stock.unit}`} />
          <ReadOnly label={d.stock.mosClosing} tooltip={d.computed.closingMos} value={`${fmtNum(closingStockMos(value))} ${d.stock.unit}`} />
        </div>
      </fieldset>
      <CarryNote gap={gap} />
    </div>
  );
}

function CarryNote({ gap }: { gap: number | null }) {
  const { d, t, fmtNum } = useI18n();
  if (gap === null) return null;
  const ok = gap < 0.01;
  return (
    <p className={`mt-2 text-xs ${ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
      {ok ? d.stock.carryOk : t(d.stock.carryMismatch, { diff: fmtNum(gap), unit: d.stock.unit })}
    </p>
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

// Nullable numeric field: clearing the input stores "not measured" (null),
// never a fake 0 (the old blank-to-0 coercion is what helped PIP read 0).
function NumberFieldNull({
  id, label, tooltip, value, onChange, step = '1', unit,
}: {
  id: string;
  label: string;
  tooltip: string;
  value: number | null;
  onChange: (v: number | null) => void;
  step?: string;
  unit?: string;
}) {
  return (
    <div>
      <label className="field-label" htmlFor={id}>
        {label} {unit && <span className="font-normal normal-case text-slate-400">({unit})</span>}
        {tooltip && <HelpHint content={tooltip} />}
      </label>
      <input
        id={id}
        type="number"
        step={step}
        className="input num"
        value={value ?? ''}
        placeholder="—"
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
    </div>
  );
}

// Presets + slider + numeric input with live Bar/kPa conversion.
function GaugeInput({
  id, presets, sliderMax, value, onChange, fmtNum, presetsLabel, onClear, clearLabel,
}: {
  id: string;
  presets: number[];
  sliderMax: number;
  value: number;
  onChange: (v: number) => void;
  fmtNum: (v: number, d?: number) => string;
  presetsLabel: string;
  // Offered for optional readings so they can be switched off again.
  onClear?: () => void;
  clearLabel?: string;
}) {
  const { d } = useI18n();
  const psi = value;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1">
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
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            className="ml-auto min-h-[32px] px-1 text-[11px] text-slate-500 underline-offset-2 hover:text-accent hover:underline dark:text-slate-400"
          >
            {clearLabel}
          </button>
        )}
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
          value={value}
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
  setTanks: (fn: (t: Tanks) => Tanks) => void,
): void {
  const { daily, kbe, mos, cpa, date } = parsed;
  setRecord((r) => ({ ...r, ...daily, ...(date ? { date } : {}) }));
  const hasKbe = kbe.opening_stock !== undefined || kbe.oil_production !== undefined || kbe.crude_transfer !== undefined;
  if (hasKbe) {
    setKbe((s) => ({
      opening_stock: kbe.opening_stock ?? s.opening_stock,
      oil_production: kbe.oil_production ?? s.oil_production,
      crude_transfer: kbe.crude_transfer ?? s.crude_transfer,
    }));
  }
  const mergeTank = (current: TankInput, incoming: Partial<TankInput>): TankInput => ({
    opening_stock: incoming.opening_stock ?? current.opening_stock,
    prod_receipt: incoming.prod_receipt ?? current.prod_receipt,
    lifting_crude: incoming.lifting_crude ?? current.lifting_crude,
    lifting_quantity_total: incoming.lifting_quantity_total ?? current.lifting_quantity_total,
    losses: incoming.losses ?? current.losses,
  });
  const hasTank = (tank: Partial<TankInput>): boolean =>
    tank.opening_stock !== undefined || tank.prod_receipt !== undefined || tank.lifting_crude !== undefined || tank.losses !== undefined;
  setTanks((current) => ({
    mos: hasTank(mos) ? mergeTank(current.mos, mos) : current.mos,
    cpa: hasTank(cpa) ? mergeTank(current.cpa, cpa) : current.cpa,
  }));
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
