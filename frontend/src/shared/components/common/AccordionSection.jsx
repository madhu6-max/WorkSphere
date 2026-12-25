import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../utils/cn';

/**
 * Lightweight progressive-disclosure accordion container respecting
 * WORKSPHERE Light/Dark semantic tokens and accessible keyboard controls.
 */
export function AccordionSection({
  id,
  title,
  subtitle = '',
  badge = null,
  headerAction = null,
  defaultOpen = false,
  open: controlledOpen,
  onToggle,
  children,
  className = '',
  contentClassName = '',
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isControlled = typeof controlledOpen === 'boolean';
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;

  const handleToggle = () => {
    const next = !isOpen;
    if (!isControlled) setUncontrolledOpen(next);
    onToggle?.(next);
  };

  const panelId = id ? `${id}-panel` : undefined;

  return (
    <section
      className={cn(
        'rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)]',
        className
      )}
    >
      <div className="flex items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={panelId}
          onClick={handleToggle}
          className="flex min-w-0 flex-1 items-center justify-between gap-3 text-start cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)] rounded-md"
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-[var(--ws-text)] sm:text-base">
                {title}
              </h2>
              {badge}
            </div>
            {subtitle ? (
              <p className="mt-0.5 truncate text-xs text-[var(--ws-text-muted)]">
                {subtitle}
              </p>
            ) : null}
          </div>
          <ChevronDown
            className={cn(
              'h-4 w-4 shrink-0 text-[var(--ws-text-muted)] transition-transform duration-150',
              isOpen && 'rotate-180'
            )}
            aria-hidden="true"
          />
        </button>
        {headerAction ? <div className="shrink-0">{headerAction}</div> : null}
      </div>

      {isOpen ? (
        <div
          id={panelId}
          className={cn(
            'border-t border-[var(--ws-border-subtle)] px-4 py-4 sm:px-5',
            contentClassName
          )}
        >
          {children}
        </div>
      ) : null}
    </section>
  );
}
