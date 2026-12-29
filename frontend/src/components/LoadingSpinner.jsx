/**
 * LoadingSpinner props:
 * - label?: string
 * - fullPage?: boolean
 * - size?: 'sm' | 'md' | 'lg'
 */
import React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../lib/format';

const SIZES = {
  sm: 'h-4 w-4',
  md: 'h-7 w-7',
  lg: 'h-10 w-10',
};

export default function LoadingSpinner({ label = 'Loading…', fullPage = false, size = 'md' }) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-2.5 text-slate-500',
        fullPage ? 'min-h-[60vh]' : 'py-10'
      )}
    >
      <Loader2 className={cn('animate-spin text-navy-900', SIZES[size] || SIZES.md)} />
      {label && <p className="text-xs font-medium text-slate-600">{label}</p>}
    </div>
  );
}
