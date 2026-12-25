import { Star } from 'lucide-react';
import { cn } from '../../../shared/utils/cn';

/**
 * Read-only 5-star rating display.
 */
export function StarRatingDisplay({ rating, count, size = 'sm' }) {
  const numeric = Number(rating) || 0;
  const iconSize = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';

  return (
    <div className="inline-flex items-center gap-1.5">
      <div className="inline-flex items-center gap-0.5" aria-label={`Rated ${numeric} out of 5`}>
        {[1, 2, 3, 4, 5].map((star) => (
          <Star
            key={star}
            className={cn(
              iconSize,
              star <= Math.round(numeric)
                ? 'fill-amber-400 text-amber-400'
                : 'text-slate-300'
            )}
            aria-hidden="true"
          />
        ))}
      </div>
      <span className="text-xs font-semibold text-slate-800">{numeric}</span>
      {typeof count === 'number' ? (
        <span className="text-xs text-slate-500">
          ({count} {count === 1 ? 'review' : 'reviews'})
        </span>
      ) : null}
    </div>
  );
}

/**
 * Accessible interactive 1–5 star rating input.
 */
export function StarRatingInput({ value, onChange }) {
  return (
    <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Star rating">
      {[1, 2, 3, 4, 5].map((star) => {
        const selected = star <= value;
        return (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={value === star}
            aria-label={`${star} ${star === 1 ? 'star' : 'stars'}`}
            onClick={() => onChange(star)}
            className="rounded p-1 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A66C2] cursor-pointer"
          >
            <Star
              className={cn(
                'h-6 w-6',
                selected ? 'fill-amber-400 text-amber-400' : 'text-slate-300 hover:text-amber-300'
              )}
              aria-hidden="true"
            />
          </button>
        );
      })}
      <span className="ml-2 text-xs font-medium text-slate-600">
        {value > 0 ? `${value} / 5` : 'Select rating'}
      </span>
    </div>
  );
}
