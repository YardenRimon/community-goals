import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface CompactGoalRowProps {
  title: string;
  primaryMetric?: React.ReactNode;
  leadingControl?: React.ReactNode;
  expanded?: boolean;
  defaultExpanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  children?: React.ReactNode;
  className?: string;
}

export function CompactGoalRow({
  title,
  primaryMetric,
  leadingControl,
  expanded: controlledExpanded,
  defaultExpanded = false,
  onExpandedChange,
  children,
  className,
}: CompactGoalRowProps) {
  const [uncontrolledExpanded, setUncontrolledExpanded] = React.useState(defaultExpanded);
  const panelId = React.useId();

  const isControlled = controlledExpanded !== undefined;
  const isExpanded = isControlled ? controlledExpanded : uncontrolledExpanded;
  const hasDetails = Boolean(children);

  function handleToggle() {
    if (!hasDetails) return;
    const next = !isExpanded;
    if (!isControlled) {
      setUncontrolledExpanded(next);
    }
    onExpandedChange?.(next);
  }

  return (
    <div
      className={cn(
        'rounded-xl border bg-surface transition-colors',
        isExpanded ? 'border-action-primary/40' : 'border-border-subtle',
        className,
      )}
    >
      <div className="flex items-center gap-2.5 px-3.5 py-3">
        {leadingControl ? <div className="shrink-0">{leadingControl}</div> : null}

        {hasDetails ? (
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-controls={panelId}
            onClick={handleToggle}
            className={cn(
              'grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 rounded-lg text-start sm:flex sm:justify-between',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action-primary focus-visible:ring-offset-2',
            )}
          >
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-[15px] font-medium leading-[1.5] text-ink-primary">
              {title}
            </span>

            <span className="contents sm:flex sm:shrink-0 sm:items-center sm:gap-2.5">
              {primaryMetric ? (
                <span className="col-start-1 row-start-2 text-xs font-medium text-ink-secondary">{primaryMetric}</span>
              ) : null}
              <ChevronDown
                className={cn(
                  'col-start-2 row-start-1 row-span-2 h-[18px] w-[18px] shrink-0 text-ink-secondary transition-transform duration-150',
                  isExpanded && 'rotate-180 text-action-primary',
                )}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </span>
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-[15px] font-medium leading-[1.5] text-ink-primary">
              {title}
            </span>
            {primaryMetric ? (
              <span className="shrink-0 text-xs font-medium text-ink-secondary">{primaryMetric}</span>
            ) : null}
          </div>
        )}
      </div>

      {hasDetails && isExpanded ? (
        <div
          id={panelId}
          className="border-t border-border-subtle bg-page px-3.5 py-3 text-sm text-ink-secondary rounded-b-xl"
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
