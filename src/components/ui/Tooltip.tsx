// Accessible tooltip: hover + keyboard focus, pure CSS, no portal needed.
import { useState, type ReactNode } from 'react';

interface TooltipProps {
  content: string;
  children: ReactNode;
  side?: 'top' | 'bottom';
  className?: string;
}

export function Tooltip({ content, children, side = 'top', className = '' }: TooltipProps) {
  const [open, setOpen] = useState(false);
  return (
    <span
      className={`relative inline-flex items-center ${className}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      tabIndex={0}
      role="note"
      aria-label={content}
    >
      {children}
      {open && (
        <span
          className={`pointer-events-none absolute z-50 w-56 rounded border border-slate-300 bg-white p-2 text-xs font-normal normal-case tracking-normal text-slate-700 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 ${
            side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          } left-1/2 -translate-x-1/2`}
          role="tooltip"
        >
          {content}
        </span>
      )}
    </span>
  );
}

// Small circled "?" that pairs with Tooltip for field labels.
export function HelpHint({ content }: { content: string }) {
  return (
    <Tooltip content={content}>
      <span
        aria-hidden="true"
        className="flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-slate-400 text-[10px] font-bold text-slate-500 dark:border-slate-600 dark:text-slate-400"
      >
        ?
      </span>
    </Tooltip>
  );
}
