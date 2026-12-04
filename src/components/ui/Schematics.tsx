// Technical illustrations: well cross-section by depth class, ESP/SSP lift
// schematics, well card icon, and equipment icons. Inline SVG, no external deps.

import type { DepthClass, EquipmentKey, LiftType } from '../../lib/types';

// Cross-section: casing, tubing, fluid level, pump depth marks. The depth
// axis highlights the selected class band (shallow/intermediate/deep/ultra).
export function DepthSection({ depthM, classKey, size = 56 }: { depthM: number; classKey: DepthClass; size?: number }) {
  const BANDS: { key: DepthClass; from: number; to: number; color: string }[] = [
    { key: 'shallow', from: 0, to: 800, color: '#10b981' },
    { key: 'intermediate', from: 800, to: 2000, color: '#f59e0b' },
    { key: 'deep', from: 2000, to: 3500, color: '#f97316' },
    { key: 'ultra_deep', from: 3500, to: 4500, color: '#ef4444' },
  ];
  const scale = size / 4500;
  const wellBottom = Math.min(depthM, 4500) * scale;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="shrink-0">
      <rect x={size * 0.15} y={0} width={size * 0.7} height={size} fill="none" />
      {BANDS.map((b) => (
        <rect
          key={b.key}
          x={size * 0.45}
          y={b.from * scale}
          width={size * 0.1}
          height={Math.max(0, (b.to - b.from) * scale)}
          fill={b.color}
          opacity={b.key === classKey ? 0.85 : 0.18}
        />
      ))}
      <rect x={size * 0.32} y={0} width={size * 0.36} height={Math.max(wellBottom, 2)} rx={1.5}
        fill="none" stroke="currentColor" strokeWidth="2" className="text-slate-500 dark:text-slate-300" />
      <line x1={size * 0.42} y1={0} x2={size * 0.42} y2={wellBottom} stroke="currentColor" strokeWidth="1" className="text-slate-400" />
      <line x1={size * 0.58} y1={0} x2={size * 0.58} y2={wellBottom} stroke="currentColor" strokeWidth="1" className="text-slate-400" />
      <rect x={size * 0.3} y={0} width={size * 0.4} height={3} fill="currentColor" className="text-slate-600 dark:text-slate-300" />
    </svg>
  );
}

// ESP schematic: motor + pump stages downhole, cable to VSD at surface.
export function EspSchematic({ size = 72, active = false }: { size?: number; active?: boolean }) {
  const pumpColor = active ? '#10b981' : 'currentColor';
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" aria-hidden="true" className="shrink-0 text-slate-500 dark:text-slate-300">
      <rect x="30" y="4" width="12" height="8" rx="1" fill="none" stroke="currentColor" strokeWidth="2" />
      <line x1="36" y1="12" x2="36" y2="26" stroke="currentColor" strokeWidth="2" />
      <rect x="28" y="26" width="16" height="14" fill="none" stroke={pumpColor} strokeWidth="2" />
      {[0, 1, 2].map((i) => (
        <line key={i} x1="29" y1={28.5 + i * 3.5} x2="43" y2={28.5 + i * 3.5} stroke={pumpColor} strokeWidth="1.2" />
      ))}
      <rect x="30" y="42" width="12" height="14" rx="2" fill="none" stroke={pumpColor} strokeWidth="2" />
      <line x1="26" y1="42" x2="26" y2="56" stroke={pumpColor} strokeWidth="1.5" />
      <circle cx="36" cy="49" r="3" fill={pumpColor} />
      <line x1="42" y1="60" x2="60" y2="66" stroke="currentColor" strokeWidth="1.4" strokeDasharray="3 2" />
      <rect x="56" y="60" width="12" height="9" rx="1" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <text x="62" y="66.5" textAnchor="middle" fontSize="5" fill="currentColor">VSD</text>
    </svg>
  );
}

// SSP schematic: pumping unit (horsehead), sucker rod, subsurface pump.
export function SspSchematic({ size = 72, active = false }: { size?: number; active?: boolean }) {
  const pumpColor = active ? '#10b981' : 'currentColor';
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" aria-hidden="true" className="shrink-0 text-slate-500 dark:text-slate-300">
      <path d="M14 14 L26 14 L26 8 L34 8 L34 14 Z" fill="none" stroke={pumpColor} strokeWidth="2" />
      <circle cx="24" cy="17" r="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <line x1="24" y1="17" x2="24" y2="52" stroke={pumpColor} strokeWidth="2" />
      <line x1="10" y1="52" x2="38" y2="52" stroke="currentColor" strokeWidth="2" />
      <path d="M24 17 L46 12" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="52" cy="11" r="4" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <rect x="44" y="6" width="6" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <rect x="30" y="54" width="12" height="10" rx="1.5" fill="none" stroke={pumpColor} strokeWidth="2" />
      <line x1="30" y1="59" x2="42" y2="59" stroke={pumpColor} strokeWidth="1.2" />
    </svg>
  );
}

export function LiftSchematic({ lift, size = 72, active = false }: { lift: LiftType; size?: number; active?: boolean }) {
  if (lift === 'esp') return <EspSchematic size={size} active={active} />;
  if (lift === 'ssp') return <SspSchematic size={size} active={active} />;
  // Natural flow: a wellhead tree with an open flow arrow, no pump hardware.
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={active ? 'text-accent' : ''}>
      <path
        d="M12 28 L20 28 L20 16 L26 16 M20 16 L20 8 L26 8 M23 4 L23 8 M20 8 L14 8 M16 4 L16 8 M4 24 L10 24 M10 21 L14 24 L10 27 Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Compact well card icon: derrick silhouette with location pin hint.
export function WellIcon({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" aria-hidden="true" className="shrink-0">
      <path d="M8 40 L22 6 L36 40" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className="text-accent" />
      <path d="M12 32 L32 32 M14 26 L30 26 M17 19 L27 19" stroke="currentColor" strokeWidth="1.6" className="text-slate-400 dark:text-slate-500" />
      <line x1="8" y1="40" x2="36" y2="40" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className="text-slate-600 dark:text-slate-300" />
    </svg>
  );
}

const EQUIP_PATHS: Record<EquipmentKey, string> = {
  // tubing: vertical pipe
  tubing: 'M14 2 L20 2 L20 26 L14 26 Z M17 26 L17 30 M12 30 L22 30',
  // rig: derrick
  rig: 'M4 28 L12 4 L20 28 M7 20 L17 20 M9 13 L15 13',
  // wellhead: tree
  wellhead: 'M13 28 L19 28 L19 16 L25 16 M19 16 L19 10 L25 10 M22 6 L22 10 M19 10 L13 10 M16 6 L16 10',
  // gauge: circle + needle
  gauge: 'M22 17 m-9 0 a9 9 0 1 0 18 0 a9 9 0 1 0 -18 0 M22 17 L28 11',
  // vsd: box + dial
  vsd: 'M6 10 L26 10 L26 26 L6 26 Z M10 15 L14 15 M10 19 L18 19 M22 14 L22 20',
  // flowmeter: pipe + rotor
  flowmeter: 'M2 14 L10 14 M22 14 L30 14 M10 10 L22 10 L22 18 L10 18 Z M16 10 L16 18',
  // sonolog: gun shape
  sonolog: 'M4 14 L16 14 L16 10 L26 10 M16 14 L20 18 M26 10 L26 6 M26 10 L26 14',
};

export function EquipmentIcon({ equip, size = 32 }: { equip: EquipmentKey; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <path d={EQUIP_PATHS[equip]} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
