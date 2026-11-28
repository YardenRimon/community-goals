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
  primary: 'bg-action-soft text-action-primary border-action-border',
  success: 'bg-success-soft text-success-ink border-success-border',
  warning: 'bg-warning-soft text-warning-ink border-warning-border',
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
