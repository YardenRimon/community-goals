import * as React from 'react';
import { cn } from '@/lib/cn';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, label, hint, error, id, rows = 3, ...props }, ref) => {
    const generatedId = React.useId();
    const textareaId = id ?? generatedId;
    const errorId = error ? `${textareaId}-error` : undefined;
    const hintId = hint ? `${textareaId}-hint` : undefined;

    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        {label ? (
          <label htmlFor={textareaId} className="text-sm font-medium text-ink-primary">
            {label}
          </label>
        ) : null}
        <textarea
          ref={ref}
          id={textareaId}
          rows={rows}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={[error ? undefined : hintId, errorId].filter(Boolean).join(' ') || undefined}
          className={cn(
            'w-full rounded-lg border bg-surface px-3 py-2.5 text-[16px] leading-relaxed text-ink-primary',
            'placeholder:text-ink-secondary/85 transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action-primary focus-visible:ring-offset-1',
            error ? 'border-danger-strong' : 'border-border-control focus-visible:border-action-primary',
            'disabled:cursor-not-allowed disabled:bg-page disabled:opacity-60',
            className,
          )}
          {...props}
        />
        {hint && !error ? (
          <span id={hintId} className="text-xs text-ink-secondary">
            {hint}
          </span>
        ) : null}
        {error ? (
          <span id={errorId} className="text-xs font-medium text-danger-ink">
            {error}
          </span>
        ) : null}
      </div>
    );
  },
);

Textarea.displayName = 'Textarea';
