import { cn } from '@/lib/cn';

export type GoalStrengthLevel = 'strong' | 'medium' | 'low';

export interface StrengthBadgeProps {
  level: GoalStrengthLevel;
  className?: string;
}

const strengthConfig: Record<
  GoalStrengthLevel,
  {
    label: string;
    containerClass: string;
    dotClass: string;
  }
> = {
  strong: {
    label: 'חזק',
    containerClass: 'bg-success-soft text-success-ink border-success-border',
    dotClass: 'bg-success-ink',
  },
  medium: {
    label: 'בינוני',
    containerClass: 'bg-warning-soft text-warning-ink border-warning-border',
    dotClass: 'bg-warning-ink',
  },
  low: {
    label: 'נמוך',
    containerClass: 'bg-panel text-ink-secondary border-border-subtle',
    dotClass: 'bg-ink-secondary',
  },
};

export function StrengthBadge({ level, className }: StrengthBadgeProps) {
  const config = strengthConfig[level];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-tight whitespace-nowrap',
        config.containerClass,
        className,
      )}
    >
      <span
        className={cn('h-2 w-2 shrink-0 rounded-full', config.dotClass)}
        aria-hidden="true"
      />
      <span>{config.label}</span>
    </span>
  );
}
