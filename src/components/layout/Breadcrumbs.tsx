import { ChevronLeft } from 'lucide-react';
import { Link } from 'react-router-dom';

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

export function Breadcrumbs({ items }: { items: readonly BreadcrumbItem[] }) {
  const trail: readonly BreadcrumbItem[] = [{ label: 'מרכז האירועים', to: '/' }, ...items];

  return (
    <nav aria-label="מיקום במערכת" className="print:hidden">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm text-ink-secondary">
        {trail.map(({ label, to }, index) => {
          const isCurrent = index === trail.length - 1;
          return (
            <li key={index} className="flex min-w-0 items-center gap-2">
              {index > 0 ? <ChevronLeft className="size-4 shrink-0" aria-hidden="true" /> : null}
              {to && !isCurrent ? (
                <Link to={to} className="inline-flex min-h-9 items-center [overflow-wrap:anywhere] font-medium text-action-primary underline underline-offset-2 focus-visible:outline-2">
                  {label}
                </Link>
              ) : (
                <span aria-current={isCurrent ? 'page' : undefined} className={isCurrent ? 'min-w-0 [overflow-wrap:anywhere] rounded-md bg-panel px-2 py-0.5 font-semibold text-walnut' : 'min-w-0 [overflow-wrap:anywhere]'}>
                  {label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
