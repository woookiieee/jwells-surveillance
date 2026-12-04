// Simple per-page legend (user feedback): a collapsible quick guide so new
// operators understand each page's purpose and flow without a manual.

import { useI18n } from '../lib/i18n';
import type { Dictionary } from '../lib/i18n/id';

export function PageLegend({ page }: { page: 'dashboard' | 'entry' | 'analysis' | 'forecast' | 'simulation' | 'backup' }) {
  const { d } = useI18n();
  const steps = d.legend[page] as readonly string[];
  return (
    <details className="rounded border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/40">
      <summary className="cursor-pointer select-none font-bold text-slate-600 dark:text-slate-300">
        <span aria-hidden="true" className="mr-1 text-accent">?</span>
        {d.legend.toggle}
      </summary>
      <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-slate-600 dark:text-slate-300">
        {steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
    </details>
  );
}
