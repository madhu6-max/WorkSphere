import { NavLink, useLocation } from 'react-router-dom';
import { cn } from '../../utils/cn';

/**
 * Reusable sidebar / drawer navigation link item.
 * Supports query-parameter exact matching (e.g., `/admin?tab=users`) so admin
 * sidebar sections highlight individually without overlapping.
 */
export function NavItem({ to, label, icon: Icon, badge, end = false, onClick }) {
  const location = useLocation();
  const hasQuery = typeof to === 'string' && to.includes('?');

  return (
    <NavLink
      to={to}
      end={end}
      onClick={onClick}
      className={({ isActive }) => {
        const active = hasQuery
          ? `${location.pathname}${location.search || '?tab=overview'}` === to
          : isActive;

        return cn(
          'group flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-[background-color,color] duration-[180ms] ease-out',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)]',
          active
            ? 'bg-[var(--ws-accent-subtle)] text-[var(--ws-accent-text)]'
            : 'text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)] hover:text-[var(--ws-text)]'
        );
      }}
    >
      {({ isActive }) => {
        const active = hasQuery
          ? `${location.pathname}${location.search || '?tab=overview'}` === to
          : isActive;

        return (
          <>
            <span className="flex min-w-0 items-center gap-2.5">
              {Icon ? (
                <Icon
                  className={cn(
                    'h-4 w-4 shrink-0 transition-colors',
                    active
                      ? 'text-[var(--ws-accent-text)]'
                      : 'text-[var(--ws-text-muted)] group-hover:text-[var(--ws-text)]'
                  )}
                  aria-hidden="true"
                />
              ) : null}
              <span className="truncate">{label}</span>
            </span>
            {badge ? (
              <span className="rounded-full bg-[var(--ws-surface-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ws-text-secondary)]">
                {badge}
              </span>
            ) : null}
          </>
        );
      }}
    </NavLink>
  );
}
