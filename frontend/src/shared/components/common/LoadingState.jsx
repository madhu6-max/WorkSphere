import { Loader2 } from 'lucide-react';
import { useLanguage } from '../../hooks/useLanguage';
import { cn } from '../../utils/cn';

/**
 * Consistent loading indicator for route transitions and async sections.
 */
export function LoadingState({
  label,
  fullHeight = false,
  className,
}) {
  const { t } = useLanguage();
  const resolvedLabel = label || t('common.loading', 'Loading...');

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white p-8 text-center',
        fullHeight ? 'min-h-[320px]' : 'min-h-[160px]',
        className
      )}
    >
      <Loader2 className="h-6 w-6 animate-spin text-[#1D4ED8]" aria-hidden="true" />
      <p className="text-sm font-medium text-slate-600">{resolvedLabel}</p>
    </div>
  );
}
