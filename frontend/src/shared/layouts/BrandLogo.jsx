import { Globe } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../hooks/useLanguage';
import { cn } from '../utils/cn';

/**
 * WORKSPHERE brand mark and wordmark.
 */
export function BrandLogo({ to = '/', size = 'md', showTagline = false, className }) {
  const { t } = useLanguage();
  const iconSizes = {
    sm: 'h-8 w-8 rounded-lg',
    md: 'h-9 w-9 rounded-lg',
    lg: 'h-10 w-10 rounded-xl',
  };

  return (
    <Link
      to={to}
      className={cn('inline-flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-focus-ring)] rounded-lg', className)}
    >
      <span
        className={cn(
          'flex items-center justify-center bg-[var(--ws-brand)] text-white shadow-xs',
          iconSizes[size] || iconSizes.md
        )}
      >
        <Globe className="h-5 w-5 text-blue-300" aria-hidden="true" />
      </span>
      <span className="flex flex-col leading-none">
        <span className="text-base font-bold tracking-tight text-[var(--ws-brand-text)] sm:text-lg">
          {t('brand.name', 'WORKSPHERE')}
        </span>
        {showTagline ? (
          <span className="mt-0.5 text-[11px] font-medium text-[var(--ws-text-muted)]">
            {t('brand.globalPlatform', 'Global Employment Platform')}
          </span>
        ) : null}
      </span>
    </Link>
  );
}
