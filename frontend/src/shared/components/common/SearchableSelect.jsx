import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useLanguage } from '../../hooks/useLanguage';
import { cn } from '../../utils/cn';

/**
 * Accessible searchable single-select control for global countries, currencies,
 * and IANA time zones. Fires standard `{ target: { name, value } }` change events.
 */
export function SearchableSelect({
  name,
  label,
  value = '',
  options = [],
  onChange,
  placeholder = 'Select option...',
  searchPlaceholder = 'Type to search...',
  emptyMessage = 'No matching options.',
  error = '',
  helperText = '',
  disabled = false,
  required = false,
  allowClear = true,
  className = '',
}) {
  const { t } = useLanguage();
  const fieldId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);

  const safeValue =
    typeof value === 'string' || typeof value === 'number'
      ? String(value)
      : value && typeof value === 'object' && 'target' in value
        ? String(value.target?.value ?? '')
        : '';

  const selectedOption = useMemo(
    () => options.find((opt) => String(opt.value) === safeValue) || null,
    [options, safeValue]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 80);
    return options
      .filter((opt) => {
        const lbl = String(opt.label || '').toLowerCase();
        const val = String(opt.value || '').toLowerCase();
        const kw = String(opt.keywords || '').toLowerCase();
        return lbl.includes(q) || val.includes(q) || kw.includes(q);
      })
      .slice(0, 80);
  }, [options, query]);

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

  const emitChange = (nextVal) => {
    onChange?.({ target: { name, value: nextVal } });
    setIsOpen(false);
    setQuery('');
  };

  return (
    <div ref={containerRef} className={cn('relative w-full', className)}>
      {label ? (
        <label
          htmlFor={fieldId}
          className="mb-1 block text-sm font-medium text-slate-700"
        >
          {label}
          {required ? <span className="ml-0.5 text-red-600">*</span> : null}
        </label>
      ) : null}

      <div className="relative">
        <button
          id={fieldId}
          type="button"
          disabled={disabled}
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          onClick={() => {
            if (disabled) return;
            const next = !isOpen;
            setIsOpen(next);
            if (next) {
              setTimeout(() => searchInputRef.current?.focus(), 0);
            }
          }}
          className={cn(
            'flex w-full items-center justify-between gap-2 rounded-lg border bg-white px-3.5 py-2.5 text-left text-sm transition-colors focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20',
            error ? 'border-red-400' : 'border-slate-300',
            disabled ? 'cursor-not-allowed bg-slate-100 text-slate-500' : 'cursor-pointer'
          )}
        >
          <span className={cn('truncate', selectedOption ? 'text-slate-900' : 'text-slate-400')}>
            {selectedOption ? selectedOption.label : safeValue || placeholder}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {allowClear && safeValue && !disabled ? (
              <span
                role="button"
                tabIndex={0}
                aria-label={t('common.clear', 'Clear selection')}
                onClick={(e) => {
                  e.stopPropagation();
                  emitChange('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    emitChange('');
                  }
                }}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            ) : null}
            <ChevronDown
              className={cn(
                'h-4 w-4 text-slate-400 transition-transform',
                isOpen ? 'rotate-180' : ''
              )}
              aria-hidden="true"
            />
          </span>
        </button>

        {isOpen ? (
          <div className="absolute z-40 mt-1.5 w-full rounded-lg border border-slate-200 bg-white shadow-lg">
            <div className="border-b border-slate-100 p-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <ul
              role="listbox"
              aria-label={label || placeholder}
              className="max-h-56 overflow-y-auto py-1 text-xs"
            >
              {filteredOptions.length === 0 ? (
                <li className="px-3 py-2 text-slate-500">{emptyMessage}</li>
              ) : (
                filteredOptions.map((opt) => {
                  const isSelected = String(opt.value) === String(value);
                  return (
                    <li key={String(opt.value)}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => emitChange(opt.value)}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors cursor-pointer',
                          isSelected
                            ? 'bg-[#EEF5FC] font-semibold text-[#0F2942]'
                            : 'text-slate-700 hover:bg-slate-50'
                        )}
                      >
                        <span className="truncate">{opt.label}</span>
                        {isSelected ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[#0A66C2]" aria-hidden="true" />
                        ) : null}
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        ) : null}
      </div>

      {helperText && !error ? (
        <p className="mt-1 text-xs text-slate-500">{helperText}</p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-1 text-xs text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}
