import { useEffect, useId, useRef, useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../../shared/hooks/useLanguage';

/**
 * Accessible contextual help popover button for complex forms and platform workflows.
 * Supports keyboard focus, Escape dismissal, tap/click toggle, and Help Center deep-links.
 */
export function ContextualHelp({
  title,
  summary,
  helpCategory = 'getting-started',
  label,
}) {
  const { t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const popoverId = useId();
  const containerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleKey = (event) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  return (
    <span ref={containerRef} className="relative inline-flex items-center align-middle">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={popoverId}
        aria-label={`${t('contextual.helpPrefix', 'Help')}: ${title}`}
        onClick={() => setIsOpen((prev) => !prev)}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#0A66C2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] cursor-pointer"
      >
        <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {isOpen ? (
        <div
          id={popoverId}
          role="region"
          aria-label={title}
          className="absolute start-0 top-full z-40 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white p-3.5 text-start text-xs shadow-lg"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold text-[#0F2942]">{title}</p>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label={t('buttons.close', 'Close help tip')}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1.5 leading-relaxed text-slate-600">{summary}</p>
            <div className="mt-2.5 border-t border-slate-100 pt-2">
              <Link
                to={`/help?category=${encodeURIComponent(helpCategory)}`}
                onClick={() => setIsOpen(false)}
                className="font-semibold text-[#0A66C2] hover:underline"
              >
                {label || t('nav.helpCenter', 'Help Center')} →
              </Link>
          </div>
        </div>
      ) : null}
    </span>
  );
}
