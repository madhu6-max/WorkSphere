import { cn } from '../../utils/cn';

const VARIANT_CLASSES = {
  primary:
    'bg-[var(--ws-btn-primary,var(--ws-accent))] text-white hover:opacity-95 focus-visible:ring-[var(--ws-focus-ring)] border border-transparent shadow-xs',
  secondary:
    'bg-[var(--ws-surface-subtle)] text-[var(--ws-text)] hover:bg-[var(--ws-border)] focus-visible:ring-[var(--ws-focus-ring)] border border-[var(--ws-border-strong)] shadow-xs',
  outline:
    'bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)] border border-[var(--ws-border-strong)] focus-visible:ring-[var(--ws-focus-ring)] shadow-xs',
  ghost:
    'bg-transparent text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)] border border-transparent focus-visible:ring-[var(--ws-focus-ring)]',
  danger:
    'bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-600 border border-transparent shadow-xs',
};

const SIZE_CLASSES = {
  sm: 'h-8 px-3 text-xs font-medium rounded-md gap-1.5',
  md: 'h-10 px-4 text-sm font-medium rounded-lg gap-2',
  lg: 'h-11 px-5 text-sm font-semibold rounded-lg gap-2',
};

/**
 * Reusable button primitive supporting consistent variants, sizes, and icons.
 */
export function Button({
  children,
  variant = 'primary',
  size = 'md',
  type = 'button',
  className,
  disabled = false,
  isLoading = false,
  leftIcon: LeftIcon,
  rightIcon: RightIcon,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      className={cn(
        'inline-flex items-center justify-center whitespace-nowrap transition-[background-color,border-color,color,box-shadow,opacity] duration-[180ms] ease-out',
        'hover:shadow-[var(--ws-shadow-xs)]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
        'disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
        VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary,
        SIZE_CLASSES[size] || SIZE_CLASSES.md,
        className
      )}
      {...props}
    >
      {LeftIcon ? <LeftIcon className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
      {children}
      {RightIcon ? <RightIcon className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
    </button>
  );
}
