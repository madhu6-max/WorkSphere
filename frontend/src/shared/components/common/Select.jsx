import { useId } from 'react';
import { cn } from '../../utils/cn';

/**
 * Accessible select control with error/hint ARIA linking and RTL-ready labels.
 */
export function Select({
  id,
  label,
  options = [],
  error,
  hint,
  className,
  containerClassName,
  required = false,
  ...props
}) {
  const generatedId = useId();
  const selectId = id || props.name || generatedId;
  const feedbackId = `${selectId}-feedback`;

  return (
    <div className={cn('space-y-1.5', containerClassName)}>
      {label ? (
        <label
          htmlFor={selectId}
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

      <select
        id={selectId}
        required={required}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error || hint ? feedbackId : undefined}
        className={cn(
          'block w-full rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3.5 py-2.5 text-sm text-[var(--ws-text)]',
          'focus:border-[var(--ws-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--ws-focus-ring)]/20',
          'disabled:bg-[var(--ws-surface-subtle)] disabled:text-[var(--ws-text-muted)]',
          error ? 'border-red-400' : '',
          className
        )}
        {...props}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      {error ? (
        <p id={feedbackId} className="text-start text-xs font-medium text-[var(--ws-danger-text)]" role="alert">
          {error}
        </p>
      ) : null}
      {!error && hint ? (
        <p id={feedbackId} className="text-start text-xs text-[var(--ws-text-muted)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
