import * as React from 'react';
import { cn } from '@/lib/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, hint, error, id, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const errorId = error ? `${inputId}-error` : undefined;
    const hintId = hint ? `${inputId}-hint` : undefined;

    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        {label ? (
          <label htmlFor={inputId} className="text-sm font-medium text-ink-primary">
            {label}
          </label>
        ) : null}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={[error ? undefined : hintId, errorId].filter(Boolean).join(' ') || undefined}
          className={cn(
            'min-h-11 w-full rounded-lg border bg-surface px-3 py-2.5 text-[16px] text-ink-primary',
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

Input.displayName = 'Input';
