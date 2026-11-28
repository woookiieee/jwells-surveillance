// Recharts trend wrapper with bilingual tooltip and theme-aware colors.
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useI18n } from '../../lib/i18n';

export interface TrendPoint {
  date: string;
  values: Record<string, number | null>;
}

interface TrendChartProps {
  points: TrendPoint[];
  series: { key: string; label: string; color: string }[];
  height?: number;
}

export function TrendChart({ points, series, height = 240 }: TrendChartProps) {
  const { d, fmtDate, fmtNum } = useI18n();
  const grid = document.documentElement.classList.contains('dark');
  const axisColor = grid ? '#64748b' : '#94a3b8';

  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={points} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
        <CartesianGrid stroke={grid ? '#1e293b' : '#e2e8f0'} strokeDasharray="3 3" />
        <XAxis dataKey="date" tick={{ fill: axisColor, fontSize: 11 }} tickFormatter={(v: string) => v.slice(5)} minTickGap={24} />
        <YAxis tick={{ fill: axisColor, fontSize: 11 }} width={48} />
        <RTooltip
          contentStyle={{
            background: grid ? '#111a2c' : '#ffffff',
            border: '1px solid ' + (grid ? '#334155' : '#e2e8f0'),
            borderRadius: 8,
            fontSize: 12,
            color: grid ? '#e2e8f0' : '#1e293b',
          }}
          labelFormatter={(v) => fmtDate(String(v))}
          formatter={(value: number | string, name: string) => [fmtNum(Number(value), 2), name]}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {series.map((s) => (
          <Line
            key={s.key}
            type="monotone"
            dataKey={(row: TrendPoint) => row.values[s.key] ?? null}
            name={s.label}
            stroke={s.color}
            strokeWidth={2}
            dot={false}
            connectNulls
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

export const CHART_COLORS = {
  bopd: '#f59e0b',
  bwpd: '#38bdf8',
  bfpd: '#a78bfa',
  wc: '#10b981',
  thp: '#ef4444',
  cp: '#38bdf8',
  pip: '#a78bfa',
  arps: '#f59e0b',
  regression: '#38bdf8',
};

export const chartEmptyState = (d: typeof import('../../lib/i18n/id').id) => d.states.empty;
