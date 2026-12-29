/**
 * StatCard props:
 * - label: string
 * - value: string | number
 * - sublabel?: string
 * - icon?: React.ComponentType (lucide-react icon)
 * - tone?: 'navy' | 'amber' | 'emerald' | 'red' | 'sky' | 'slate'
 * - trend?: string (optional short pill text)
 * - onClick?: () => void
 * - className?: string
 */
import React from 'react';
import { cn } from '../lib/format';

const TONE_STYLES = {
  navy: { iconWrap: 'bg-navy-50 text-navy-900 border-navy-100', bar: 'bg-navy-900' },
  amber: { iconWrap: 'bg-amber-50 text-amber-700 border-amber-200', bar: 'bg-auto-500' },
  emerald: { iconWrap: 'bg-emerald-50 text-emerald-700 border-emerald-200', bar: 'bg-emerald-600' },
  red: { iconWrap: 'bg-red-50 text-red-700 border-red-200', bar: 'bg-red-600' },
  sky: { iconWrap: 'bg-sky-50 text-sky-700 border-sky-200', bar: 'bg-sky-600' },
  slate: { iconWrap: 'bg-slate-100 text-slate-700 border-slate-200', bar: 'bg-slate-500' },
};

export default function StatCard({
  label,
  value,
  sublabel,
  icon: Icon,
  tone = 'navy',
  trend,
  onClick,
  className,
}) {
  const styles = TONE_STYLES[tone] || TONE_STYLES.navy;
  const Comp = onClick ? 'button' : 'div';

  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'civic-card relative overflow-hidden p-4 sm:p-5 text-left transition',
        onClick && 'hover:border-slate-300 hover:shadow-elevated cursor-pointer w-full',
        className
      )}
    >
      <span className={cn('absolute inset-x-0 top-0 h-0.5', styles.bar)} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className="mt-1.5 text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 tabular-nums">
            {value}
          </p>
          {sublabel && <p className="mt-1 text-xs text-slate-500">{sublabel}</p>}
          {trend && (
            <span className="mt-2 inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
              {trend}
            </span>
          )}
        </div>
        {Icon && (
          <div
            className={cn(
              'flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl border',
              styles.iconWrap
            )}
          >
            <Icon className="h-5 w-5" />
          </div>
        )}
      </div>
    </Comp>
  );
}
