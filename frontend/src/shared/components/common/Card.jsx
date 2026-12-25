import { cn } from '../../utils/cn';

/**
 * Surface container card with subtle border and shadow.
 */
export function Card({ children, className, padding = 'md', ...props }) {
  const paddingMap = {
    none: '',
    sm: 'p-3.5',
    md: 'p-4 sm:p-5',
    lg: 'p-5 sm:p-6',
  };

  return (
    <div
      className={cn(
        'rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] shadow-[var(--ws-shadow-xs)] transition-[border-color,box-shadow] duration-[200ms] ease-out',
        paddingMap[padding] ?? paddingMap.md,
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action, className }) {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-3', className)}>
      <div>
        <h2 className="text-base font-semibold text-[var(--ws-text)]">{title}</h2>
        {subtitle ? <p className="mt-1 text-sm text-[var(--ws-text-muted)]">{subtitle}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
