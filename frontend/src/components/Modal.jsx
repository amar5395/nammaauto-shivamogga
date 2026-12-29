/**
 * Modal props:
 * - open: boolean
 * - onClose: () => void
 * - title?: string
 * - subtitle?: string
 * - size?: 'sm' | 'md' | 'lg' | 'xl'
 * - footer?: React.ReactNode
 * - children: React.ReactNode
 */
import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { cn } from '../lib/format';

const SIZE_MAP = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export default function Modal({ open, onClose, title, subtitle, size = 'md', footer, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Dialog'}
    >
      <div
        className="absolute inset-0 bg-navy-950/55 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        className={cn(
          'modal-pop-3d relative z-10 flex w-full max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_28px_65px_-16px_rgba(9,26,43,0.45),inset_0_1px_0_rgba(255,255,255,0.95)]',
          SIZE_MAP[size] || SIZE_MAP.md
        )}
      >
        {(title || onClose) && (
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50/70 px-5 py-4">
            <div className="min-w-0">
              {title && <h2 className="text-lg font-bold text-slate-900">{title}</h2>}
              {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
