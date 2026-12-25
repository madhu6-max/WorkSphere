import { useId } from 'react';
import { cn } from '../../utils/cn';

/**
 * Accessible form input with optional label, icon, helper text, error association,
 * and logical RTL-ready spacing.
 */
export function Input({
  id,
  label,
  error,
  hint,
  leftIcon: LeftIcon,
  className,
  containerClassName,
  required = false,
  ...props
}) {
  const generatedId = useId();
  const inputId = id || props.name || generatedId;
  const feedbackId = `${inputId}-feedback`;

  return (
    <div className={cn('space-y-1.5', containerClassName)}>
      {label ? (
        <label
          htmlFor={inputId}
          className="block text-start text-sm font-medium text-[var(--ws-text-secondary)]"
        >
          {label}
          {required ? (
            <span className="ms-1 text-[var(--ws-danger-text)]" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
      ) : null}

      <div className="relative">
        {LeftIcon ? (
          <LeftIcon
            className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ws-text-subtle)]"
            aria-hidden="true"
          />
        ) : null}

        <input
          id={inputId}
          required={required}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error || hint ? feedbackId : undefined}
          className={cn(
            'block w-full rounded-lg border bg-[var(--ws-surface)] px-3.5 py-2.5 text-sm text-[var(--ws-text)] placeholder:text-[var(--ws-text-subtle)]',
            'transition-colors focus:border-[var(--ws-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--ws-focus-ring)]/20',
            'disabled:bg-[var(--ws-surface-subtle)] disabled:text-[var(--ws-text-muted)] disabled:cursor-not-allowed',
            error
              ? 'border-red-400 focus:border-red-500 focus:ring-red-500/20'
              : 'border-[var(--ws-border-strong)]',
            LeftIcon ? 'ps-10' : '',
            className
          )}
          {...props}
        />
      </div>

      {error ? (
        <p id={feedbackId} className="text-start text-xs font-medium text-[var(--ws-danger-text)]" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={feedbackId} className="text-start text-xs text-[var(--ws-text-muted)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
