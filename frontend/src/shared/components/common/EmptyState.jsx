import { Inbox } from 'lucide-react';
import { cn } from '../../utils/cn';

/**
 * Reusable empty or placeholder module state with optional action slot.
 */
export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  badge,
  className,
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center',
        className
      )}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-[#1D4ED8]">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </div>

      {badge ? <div className="mt-4">{badge}</div> : null}

      <h3 className="mt-3 text-base font-semibold text-slate-900">{title}</h3>
      {description ? (
        <p className="mt-1.5 max-w-md text-sm text-slate-600">{description}</p>
      ) : null}

      {action ? <div className="mt-5 flex flex-wrap justify-center gap-2.5">{action}</div> : null}
    </div>
  );
}
