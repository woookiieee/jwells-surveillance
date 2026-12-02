// Global well switch: the selected well is app-wide state, so Dashboard,
// Analisa, Forecast and Simulasi always read the same well.

import { useAppData } from '../lib/AppDataContext';
import { useI18n } from '../lib/i18n';

export function WellSwitch({ className = '' }: { className?: string }) {
  const { wells, selectedWell, setSelectedWellId } = useAppData();
  const { d } = useI18n();
  if (wells.length < 2) return null;

  return (
    <div
      role="group"
      aria-label={d.wells.selected}
      className={`chip inline-flex flex-wrap gap-0.5 rounded-full border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-900/70 ${className}`}
    >
      {wells.map((w) => {
        const on = selectedWell?.id === w.id;
        return (
          <button
            key={w.id}
            type="button"
            onClick={() => setSelectedWellId(w.id)}
            aria-pressed={on}
            className={`min-h-[36px] rounded-full px-3 text-xs font-bold transition ${
              on
                ? 'bg-panel-light text-accent-strong shadow-sm dark:bg-panel-dark dark:text-accent'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            {w.id}
          </button>
        );
      })}
    </div>
  );
}
