// Manometer icon with the needle angle driven by the value within its class.
import type { PressureClass } from '../../lib/types';

const CLASS_ARC: Record<PressureClass, [number, number]> = {
  low: [0, 50],
  medium: [50, 500],
  high: [500, 2000],
  ultra_high: [2000, 3000],
};

const CLASS_COLOR: Record<PressureClass, string> = {
  low: '#10b981',
  medium: '#f59e0b',
  high: '#f97316',
  ultra_high: '#ef4444',
};

interface GaugeIconProps {
  cls: PressureClass;
  size?: number;
  psi?: number;
}

export function GaugeIcon({ cls, size = 40, psi }: GaugeIconProps) {
  const [min, max] = CLASS_ARC[cls];
  const frac = psi !== undefined && psi !== null ? Math.min(1, Math.max(0, (psi - min) / (max - min))) : 0.5;
  const angle = -120 + frac * 240;
  const color = CLASS_COLOR[cls];
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
      <circle cx="24" cy="24" r="20" fill="none" stroke={color} strokeWidth="3" />
      <circle cx="24" cy="24" r="17" fill="currentColor" className="text-slate-100 dark:text-slate-900" />
      <g transform={`rotate(${angle} 24 24)`}>
        <line x1="24" y1="24" x2="24" y2="10" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round" />
      </g>
      <circle cx="24" cy="24" r="2.5" fill={color} />
      <line x1="10" y1="34" x2="14" y2="30" stroke={color} strokeWidth="1.5" />
      <line x1="38" y1="34" x2="34" y2="30" stroke={color} strokeWidth="1.5" />
      <line x1="24" y1="7" x2="24" y2="11" stroke={color} strokeWidth="1.5" />
    </svg>
  );
}

export const gaugeClassColor = CLASS_COLOR;
