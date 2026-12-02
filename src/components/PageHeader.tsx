// Shared page header: one identity for every page. The dark band with the
// soft peach-to-sky gradient (GenCompl.ai reference) is the single decorative
// element per page; content below stays plain control-room panels.

import type { ReactNode } from 'react';

export function PageHeader({
  title, subtitle, right,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <div className="page-hero rounded-card p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 max-w-2xl text-sm opacity-80">{subtitle}</p>}
        </div>
        {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
      </div>
    </div>
  );
}
