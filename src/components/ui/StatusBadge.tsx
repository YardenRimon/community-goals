import * as React from 'react';
import { cn } from '@/lib/cn';

export type StatusTone = 'neutral' | 'primary' | 'success' | 'warning';

export interface StatusBadgeProps {
  tone?: StatusTone;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

const toneClasses: Record<StatusTone, string> = {
  neutral: 'bg-panel text-ink-secondary border-border-subtle',
  primary: 'bg-blue-100 text-blue-900 border-blue-300',
  success: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  warning: 'bg-amber-100 text-amber-900 border-amber-300',
};

export function StatusBadge({
  tone = 'neutral',
  icon,
  children,
  className,
}: StatusBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-tight max-w-full',
        toneClasses[tone],
        className,
      )}
    >
      {icon ? <span className="shrink-0">{icon}</span> : null}
      <span className="min-w-0">{children}</span>
    </span>
  );
}
