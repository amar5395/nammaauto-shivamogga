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
  navy: {
    iconWrap: 'bg-gradient-to-br from-navy-700 to-navy-900 text-white border border-navy-800/40',
    bar: 'bg-gradient-to-r from-navy-900 via-navy-600 to-navy-400',
  },
  amber: {
    iconWrap: 'bg-gradient-to-br from-amber-300 to-amber-500 text-navy-950 border border-amber-400/50',
    bar: 'bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-300',
  },
  emerald: {
    iconWrap: 'bg-gradient-to-br from-emerald-500 to-emerald-700 text-white border border-emerald-600/40',
    bar: 'bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-400',
  },
  red: {
    iconWrap: 'bg-gradient-to-br from-red-500 to-red-700 text-white border border-red-600/40',
    bar: 'bg-gradient-to-r from-red-600 via-red-500 to-orange-400',
  },
  sky: {
    iconWrap: 'bg-gradient-to-br from-sky-500 to-blue-700 text-white border border-sky-600/40',
    bar: 'bg-gradient-to-r from-sky-600 via-sky-500 to-cyan-400',
  },
  slate: {
    iconWrap: 'bg-gradient-to-br from-slate-600 to-slate-800 text-white border border-slate-700/40',
    bar: 'bg-gradient-to-r from-slate-600 via-slate-500 to-slate-400',
  },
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
        'civic-card-3d group overflow-hidden p-4 sm:p-5 text-left',
        onClick && 'cursor-pointer w-full',
        className
      )}
    >
      <span className={cn('absolute inset-x-0 top-0 h-1 rounded-t-2xl', styles.bar)} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className="mt-1.5 text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 tabular-nums">
            {value}
          </p>
          {sublabel && <p className="mt-1 text-xs text-slate-500">{sublabel}</p>}
          {trend && (
            <span className="mt-2 inline-flex rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700 shadow-sm">
              {trend}
            </span>
          )}
        </div>
        {Icon && (
          <div
            className={cn(
              'icon-cube-3d h-10 w-10 sm:h-11 sm:w-11 shrink-0',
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
