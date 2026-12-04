// Well scope picker: a dropdown with a checklist. Checked wells form the
// scope for the multi-well charts and the periodic report; clicking a name
// makes it the active well. "+ Add New Well" lives here too, so future wells
// are added from the same place they are selected (user feedback).
//
// The panel renders through a portal at a FIXED position: animated page
// sections create stacking contexts, so an absolutely-positioned dropdown
// inside the hero could be painted behind later panels (user feedback:
// "dropdown supaya bisa kedepan"). Portal + high z-index keeps it on top on
// every page.

import { AnimatePresence, motion } from 'motion/react';
import { useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppData } from '../lib/AppDataContext';
import { useI18n } from '../lib/i18n';
import { useAuth } from '../lib/auth';
import { AddWellModal } from './WellSelector';

const PANEL_W = 320;

export function WellSwitch({ className = '' }: { className?: string }) {
  const { wells, selectedWell, setSelectedWellId, checkedWellIds, toggleCheckedWell, saveWell } = useAppData();
  const { d } = useI18n();
  const reduce = useReducedMotion();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const placePanel = useCallback(() => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(8, Math.min(r.right - PANEL_W, window.innerWidth - PANEL_W - 8));
    setPos({ top: r.bottom + 6, left });
  }, []);

  const openPanel = useCallback(() => {
    placePanel();
    setOpen(true);
  }, [placePanel]);

  useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || btnRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onReflow = () => {
      // Reposition (do not close): scrollIntoView on panel inputs or page
      // scroll must not strand the fixed panel away from its trigger.
      placePanel();
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onReflow, true);
    window.addEventListener('resize', onReflow);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onReflow, true);
      window.removeEventListener('resize', onReflow);
    };
  }, [open]);

  return (
    <div className={`relative ${className}`}>
      <button
        ref={btnRef}
        type="button"
        onClick={() => (open ? setOpen(false) : openPanel())}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="chip inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3 text-xs font-bold shadow-sm dark:border-slate-600 dark:bg-slate-800"
      >
        {d.wells.scopeLabel}:{' '}
        <span className="text-accent-strong dark:text-accent">{selectedWell?.id ?? '—'}</span>
        <span className="rounded-full bg-accent/20 px-1.5 text-[10px] text-accent-strong dark:text-accent">
          {checkedWellIds.length}
        </span>
        <span aria-hidden="true">▾</span>
      </button>

      {createPortal(
        <AnimatePresence>
          {open && pos && (
            <motion.div
              ref={panelRef}
              initial={reduce ? false : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15 }}
              style={{ position: 'fixed', top: pos.top, left: pos.left, width: PANEL_W, zIndex: 80 }}
              className="rounded-card border border-slate-300 bg-white p-2 shadow-2xl dark:border-slate-600 dark:bg-slate-800"
              role="listbox"
              aria-label={d.wells.scopeLabel}
            >
              <p className="mb-1 px-1 text-[11px] text-slate-500 dark:text-slate-400">{d.wells.scopeHint}</p>
              {wells.map((w) => {
                const checked = checkedWellIds.includes(w.id);
                // Every checked well is active (user rule: centang = aktif).
                const active = checked;
                return (
                  <div
                    key={w.id}
                    className={`flex items-center gap-2 rounded px-2 py-1.5 ${
                      active ? 'bg-accent/15' : 'hover:bg-slate-100 dark:hover:bg-slate-700/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-amber-500"
                      checked={checked}
                      onChange={() => toggleCheckedWell(w.id)}
                      aria-label={`${d.wells.scopeLabel}: ${w.id}`}
                    />
                    <button
                      type="button"
                      className="min-h-[32px] flex-1 text-left text-xs"
                      onClick={() => setSelectedWellId(w.id)}
                    >
                      <span className={`font-bold ${active ? 'text-accent-strong dark:text-accent' : ''}`}>{w.id}</span>
                      <span className="ml-1.5 text-slate-500 dark:text-slate-400">{w.location}</span>
                      {active && (
                        <span className="ml-1.5 rounded-full border border-accent/50 bg-white px-1.5 text-[10px] font-bold text-accent-strong dark:bg-transparent dark:text-accent">
                          {d.wells.activeTag}
                        </span>
                      )}
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                className="mt-1 w-full rounded border border-dashed border-slate-400 px-2 py-1.5 text-xs text-slate-600 hover:border-accent hover:text-accent dark:border-slate-500 dark:text-slate-300"
                onClick={() => {
                  setAddOpen(true);
                  setOpen(false);
                }}
                disabled={!user}
              >
                {d.wells.addWell}
              </button>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
      <AddWellModal open={addOpen} onClose={() => setAddOpen(false)} onSave={saveWell} />
    </div>
  );
}
