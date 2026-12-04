// Trace a Control Loop: interactive cause-effect chain diagram.
// [Hz / Mode] -> [Intake & Fluid Level] -> [Diff Pressure & THP/CP] -> [BFPD & BOPD]

import { motion } from 'motion/react';
import { useReducedMotion } from 'motion/react';
import { useState } from 'react';
import type { DailyRecord, Well } from '../lib/types';
import { grossFluid, pipDeltaPsi, submergenceM, pipDisplayPsi, fmtPsi, lastKnownPip } from '../lib/calc/production';
import { useI18n } from '../lib/i18n';

interface ControlLoopProps {
  well: Well;
  latest: DailyRecord | null;
  /** Full ascending history of this well: enables the "last measured PIP". */
  rows?: DailyRecord[];
}

interface Node {
  key: string;
  titleKey: 'nodeHz' | 'nodeIntake' | 'nodeDp' | 'nodeFlow';
  descKey: 'nodeHzDesc' | 'nodeIntakeDesc' | 'nodeDpDesc' | 'nodeFlowDesc';
  values: (r: DailyRecord | null, w: Well, rows?: DailyRecord[]) => { label: string; value: string }[];
}

const NODES: Node[] = [
  {
    key: 'hz',
    titleKey: 'nodeHz',
    descKey: 'nodeHzDesc',
    values: (r, w) => {
      if (w.lift_type === 'esp') {
        return [{ label: 'Hz', value: r?.esp_hz?.toFixed(0) ?? '—' }, { label: 'mode', value: r?.op_mode ?? '—' }];
      }
      if (w.lift_type === 'ssp') {
        // Site SSP runs on a VSD: report Hz (SPM only on legacy rod pumps).
        const hz = r?.esp_hz;
        const label = hz !== null && hz !== undefined ? 'Hz' : 'SPM';
        const value = hz !== null && hz !== undefined ? hz.toFixed(0) : r?.spm?.toFixed(1) ?? '—';
        return [{ label, value }, { label: 'mode', value: r?.op_mode ?? '—' }];
      }
      // Natural flow: the throttle is the wellhead, not a pump.
      return [{ label: 'THP', value: fmtPsi(r?.thp_psi) }, { label: 'mode', value: r?.op_mode ?? '—' }];
    },
  },
  {
    key: 'intake',
    titleKey: 'nodeIntake',
    descKey: 'nodeIntakeDesc',
    values: (r, w, rows) => {
      const sub = r ? submergenceM(w.pump_depth_m, r.wfl_m) : null;
      // Measured PIP on this day -> sonolog hydrostatic estimate (tagged) ->
      // last measured PIP with its date. Never mirrors THP (that is what made
      // PIP read as 0 on shut-in days).
      const pip = r
        ? pipDisplayPsi(r.pip_avg_psi, w.pump_depth_m, r.wfl_m, w.fluid_gradient_psi_per_m)
        : { value: null, estimated: false };
      const lk = pip.value === null && rows ? lastKnownPip(rows) : null;
      const value =
        pip.value !== null
          ? fmtPsi(pip.value) + (pip.estimated ? ' (est)' : '')
          : lk
            ? `${fmtPsi(lk.value)} (${lk.date.slice(5)})`
            : '—';
      return [
        {
          label: pip.estimated ? 'PIP est' : lk ? 'PIP last' : 'PIP',
          value,
        },
        { label: 'WFL', value: r?.wfl_m?.toFixed(0) ? `${r.wfl_m.toFixed(0)} m` : '—' },
        { label: 'sub', value: sub !== null ? `${sub.toFixed(0)} m` : '—' },
      ];
    },
  },
  {
    key: 'dp',
    titleKey: 'nodeDp',
    descKey: 'nodeDpDesc',
    values: (r) => {
      const dp = r?.pdp_psi != null && r?.pip_avg_psi != null ? r.pdp_psi - r.pip_avg_psi : null;
      const pipD = r ? pipDeltaPsi(r.pip_avg_psi, r.pip_last_psi) : null;
      return [
        { label: 'ΔP', value: dp !== null ? dp.toFixed(0) : '—' },
        { label: 'THP', value: r?.thp_psi.toFixed(0) ?? '—' },
        { label: 'CP', value: r?.cp_psi.toFixed(0) ?? '—' },
        { label: 'ΔPIP', value: pipD !== null ? pipD.toFixed(1) : '—' },
      ];
    },
  },
  {
    key: 'flow',
    titleKey: 'nodeFlow',
    descKey: 'nodeFlowDesc',
    values: (r) => [
      { label: 'BFPD', value: r ? grossFluid(r.bopd, r.bwpd).toFixed(1) : '—' },
      { label: 'BOPD', value: r?.bopd.toFixed(2) ?? '—' },
    ],
  },
];

export function ControlLoop({ well, latest, rows }: ControlLoopProps) {
  const { d } = useI18n();
  const reduce = useReducedMotion();
  const [openKey, setOpenKey] = useState<string | null>('hz');
  const openNode = NODES.find((n) => n.key === openKey);

  return (
    <div>
      <div className="flex flex-wrap items-stretch gap-2">
        {NODES.map((n, i) => {
          const open = openKey === n.key;
          return (
            <div key={n.key} className="flex items-stretch gap-2">
              <button
                type="button"
                onClick={() => setOpenKey(open ? null : n.key)}
                aria-expanded={open}
                className={`min-h-[44px] rounded border px-3 py-2 text-left transition ${
                  open
                    ? 'border-accent bg-accent/10'
                    : 'border-slate-300 hover:border-accent dark:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">{d.analysis[n.titleKey]}</div>
                <div className="mt-1 flex gap-2">
                  {n.values(latest, well, rows).map((v) => (
                    <span key={v.label} className="num text-[11px] text-slate-500 dark:text-slate-400">
                      {v.label} <span className="font-bold text-slate-800 dark:text-slate-100">{v.value}</span>
                    </span>
                  ))}
                </div>
              </button>
              {i < NODES.length - 1 && (
                <motion.span
                  aria-hidden="true"
                  className="flex items-center text-accent"
                  animate={reduce ? {} : { x: [0, 3, 0] }}
                  transition={reduce ? undefined : { repeat: Infinity, duration: 1.6, delay: i * 0.2 }}
                >
                  →
                </motion.span>
              )}
            </div>
          );
        })}
      </div>
      {openNode && (
        <motion.p
          key={openNode.key}
          initial={reduce ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
          className="mt-3 rounded border border-slate-200 bg-slate-50 p-3 text-sm dark:border-slate-800 dark:bg-slate-900/60"
        >
          {d.analysis[openNode.descKey]}
        </motion.p>
      )}
    </div>
  );
}
