// Visual Well Selector: cards with technical icon, coordinates, depth, and
// lift type. Includes "+ Add New Well" with an edit form (motion dropdown).

import { AnimatePresence, motion } from 'motion/react';
import { useReducedMotion } from 'motion/react';
import { useState } from 'react';
import type { EquipmentKey, Well } from '../lib/types';
import { useI18n } from '../lib/i18n';
import { useAppData } from '../lib/AppDataContext';
import { DepthSection, LiftSchematic, WellIcon } from './ui/Schematics';
import { HelpHint } from './ui/Tooltip';
import { Modal } from './ui/Modal';
import { EQUIPMENT_KEYS, LIFT_TYPES, emptyGaugeClasses } from '../lib/wells';
import { useAuth } from '../lib/auth';

export function WellSelector() {
  const { wells, selectedWellId, setSelectedWellId, saveWell } = useAppData();
  const { d, fmtNum } = useI18n();
  const reduce = useReducedMotion();
  const { user } = useAuth();
  const [addOpen, setAddOpen] = useState(false);

  return (
    <section aria-label={d.wells.selectorTitle}>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {d.wells.selectorTitle}
        </h2>
        <button type="button" className="btn-ghost !min-h-0 px-2.5 py-1.5 text-xs" onClick={() => setAddOpen(true)} disabled={!user}>
          {d.wells.addWell}
        </button>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {wells.map((w) => {
          const selected = w.id === selectedWellId;
          return (
            <motion.button
              layout
              key={w.id}
              type="button"
              onClick={() => setSelectedWellId(w.id)}
              aria-pressed={selected}
              initial={reduce ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className={`rounded-card border p-3 text-left transition ${
                selected
                  ? 'border-accent bg-accent/10 shadow-md'
                  : 'border-slate-200 bg-panel-light hover:border-accent/60 dark:border-slate-800 dark:bg-panel-dark'
              }`}
            >
              <div className="flex items-start gap-3">
                <span className="text-slate-600 dark:text-slate-300">
                  <WellIcon size={36} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold">{w.id}</span>
                    <span className="num text-[11px] text-slate-500 dark:text-slate-400">
                      {fmtNum(w.depth_m, 0)} {d.depth.meters}
                    </span>
                  </div>
                  <div className="truncate text-xs text-slate-500 dark:text-slate-400">{w.location}</div>
                  <div className="num mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                    {w.latitude.toFixed(4)}, {w.longitude.toFixed(4)}
                  </div>
                </div>
                <DepthSection depthM={w.depth_m} classKey={w.depth_class} size={40} />
              </div>
              <div className="mt-2 flex items-center gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                <LiftSchematic lift={w.lift_type} size={30} active={selected} />
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {d.lift[w.lift_type]}
                </span>
              </div>
            </motion.button>
          );
        })}
      </div>
      <AddWellModal open={addOpen} onClose={() => setAddOpen(false)} onSave={saveWell} />
    </section>
  );
}

export function AddWellModal({
  open,
  onClose,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  onSave: (w: Well) => Promise<boolean>;
}) {
  const { wells } = useAppData();
  const { d } = useI18n();
  const [id, setId] = useState('');
  const [location, setLocation] = useState('');
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [depth, setDepth] = useState('');
  const [pumpDepth, setPumpDepth] = useState('');
  const [lift, setLift] = useState<Well['lift_type']>('esp');
  const [power, setPower] = useState<Well['power_source']>(null);
  const [equipment, setEquipment] = useState<EquipmentKey[]>(['tubing', 'wellhead', 'gauge']);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setId('');
    setLocation('');
    setLat('');
    setLon('');
    setDepth('');
    setPumpDepth('');
    setLift('esp');
    setPower(null);
    setEquipment(['tubing', 'wellhead', 'gauge']);
    setError(null);
  };

  const submit = async () => {
    const depthM = Number(depth);
    if (!id.trim() || !location.trim() || !Number.isFinite(depthM) || depthM <= 0) {
      setError(d.form.validationRequired);
      return;
    }
    const normalizedId = id.trim().toUpperCase();
    if (wells.some((w) => w.id === normalizedId)) {
      setError(d.wells.idExists);
      return;
    }
    const well: Well = {
      id: normalizedId,
      location: location.trim(),
      latitude: Number(lat) || 0,
      longitude: Number(lon) || 0,
      depth_m: depthM,
      depth_class: depthM < 800 ? 'shallow' : depthM <= 2000 ? 'intermediate' : depthM <= 3500 ? 'deep' : 'ultra_deep',
      lift_type: lift,
      power_source: power,
      pump_depth_m: Number(pumpDepth) || depthM - 50,
      fluid_gradient_psi_per_m: 0.098,
      equipment,
      gauge_classes: emptyGaugeClasses(),
      created_at: new Date().toISOString(),
    };
    const ok = await onSave(well);
    if (ok) {
      reset();
      onClose();
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={d.wells.addTitle}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="field-label" htmlFor="new-well-id">{d.wells.wellId} *</label>
            <input id="new-well-id" className="input" value={id} onChange={(e) => setId(e.target.value)} placeholder="WSI-02" />
          </div>
          <div>
            <label className="field-label" htmlFor="new-well-loc">{d.wells.location} *</label>
            <input id="new-well-loc" className="input" value={location} onChange={(e) => setLocation(e.target.value)} />
          </div>
          <div>
            <label className="field-label" htmlFor="new-well-lat">{d.wells.latitude}</label>
            <input id="new-well-lat" className="input" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} />
          </div>
          <div>
            <label className="field-label" htmlFor="new-well-lon">{d.wells.longitude}</label>
            <input id="new-well-lon" className="input" inputMode="decimal" value={lon} onChange={(e) => setLon(e.target.value)} />
          </div>
          <div>
            <label className="field-label" htmlFor="new-well-depth">{d.wells.depth} *</label>
            <input id="new-well-depth" className="input" inputMode="numeric" value={depth} onChange={(e) => setDepth(e.target.value)} />
          </div>
          <div>
            <label className="field-label" htmlFor="new-well-pump">{d.wells.pumpDepth}</label>
            <input id="new-well-pump" className="input" inputMode="numeric" value={pumpDepth} onChange={(e) => setPumpDepth(e.target.value)} />
          </div>
        </div>
        <div>
          <span className="field-label">{d.wells.liftType}</span>
          <div className="flex gap-2">
            {LIFT_TYPES.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLift(l)}
                aria-pressed={lift === l}
                className={`flex flex-1 flex-col items-center rounded border p-2 text-xs ${
                  lift === l ? 'border-accent bg-accent/10' : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                <LiftSchematic lift={l} size={44} active={lift === l} />
                {d.lift[l]}
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="field-label">{d.wells.powerLabel}</span>
          <div className="flex gap-2">
            {(['diesel', 'gas', 'pln'] as const).map((ps) => (
              <button
                key={ps}
                type="button"
                onClick={() => setPower(power === ps ? null : ps)}
                aria-pressed={power === ps}
                className={`flex-1 rounded border px-2 py-1.5 text-xs font-semibold ${
                  power === ps ? 'border-accent bg-accent/10' : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                {d.wells[`power_${ps}` as keyof typeof d.wells] as string}
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="field-label">{d.wells.equipmentLabel}</span>
          <div className="flex flex-wrap gap-2">
            {EQUIPMENT_KEYS.map((eq) => {
              const on = equipment.includes(eq);
              return (
                <button
                  key={eq}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setEquipment((prev) => (on ? prev.filter((x) => x !== eq) : [...prev, eq]))}
                  className={`flex items-center gap-1.5 rounded border px-2 py-1.5 text-xs ${
                    on ? 'border-accent bg-accent/10' : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <span className="text-slate-500 dark:text-slate-300">{d.equipment[eq]}</span>
                  {on && <span aria-hidden="true">✓</span>}
                </button>
              );
            })}
          </div>
        </div>
        {error && (
          <p role="alert" className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            {d.common.cancel}
          </button>
          <button type="button" className="btn-primary" onClick={submit}>
            {d.wells.saveWell}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function WellHint() {
  const { d } = useI18n();
  return <HelpHint content={d.wells.idTooltip} />;
}
