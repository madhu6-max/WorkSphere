import { Card } from '../common/Card';
import { cn } from '../../utils/cn';

/**
 * Reusable feature/category highlight card.
 */
export function FeatureCard({
  icon: Icon,
  title,
  description,
  footer,
  onClick,
  className,
}) {
  const interactive = typeof onClick === 'function';

  return (
    <Card
      padding="md"
      onClick={onClick}
      className={cn(
        'flex h-full flex-col justify-between transition-colors',
        interactive ? 'cursor-pointer hover:border-[#1D4ED8]/40 hover:bg-slate-50/70' : '',
        className
      )}
    >
      <div>
        {Icon ? (
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-[#1D4ED8]">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
        ) : null}
        <h3 className="mt-4 text-base font-semibold text-slate-900">{title}</h3>
        {description ? (
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{description}</p>
        ) : null}
      </div>

      {footer ? <div className="mt-4 pt-3 border-t border-slate-100">{footer}</div> : null}
    </Card>
  );
}
