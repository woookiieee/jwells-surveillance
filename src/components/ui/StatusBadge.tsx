import type { AlertLevel } from '../../lib/types';
import { useI18n } from '../../lib/i18n';

const LEVEL_STYLE: Record<AlertLevel, string> = {
  normal: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/40',
  warning: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/40',
  critical: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/40',
};

export function StatusBadge({ level, small = false }: { level: AlertLevel; small?: boolean }) {
  const { d } = useI18n();
  const label = level === 'normal' ? d.analysis.level_normal : level === 'warning' ? d.analysis.level_warning : d.analysis.level_critical;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold ${LEVEL_STYLE[level]} ${
        small ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      }`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}
