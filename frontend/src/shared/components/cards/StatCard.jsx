import { Card } from '../common/Card';
import { cn } from '../../utils/cn';

/**
 * Reusable metric / summary card for dashboards and overview sections.
 */
export function StatCard({ label, value, helper, icon: Icon, badge, className }) {
  return (
    <Card padding="md" className={cn('flex flex-col justify-between gap-3', className)}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--ws-text-muted)]">
            {label}
          </p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight text-[var(--ws-text)]">
            {value}
          </p>
        </div>
        {Icon ? (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--ws-accent-subtle)] text-[var(--ws-accent-text)]">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2">
        {helper ? <p className="text-xs text-[var(--ws-text-muted)]">{helper}</p> : <span />}
        {badge}
      </div>
    </Card>
  );
}
