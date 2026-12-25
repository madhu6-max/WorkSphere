import { useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { useLanguage } from '../../hooks/useLanguage';
import { cn } from '../../utils/cn';

/**
 * Reusable searchable multi-select catalogue picker.
 * Expects items with `{ id, name, category?, categoryLabel?, originalName?, description? }`.
 */
export function SearchableMultiSelect({
  items = [],
  selectedIds = [],
  onToggle,
  searchPlaceholder = 'Search...',
  emptyMessage = 'No matching items found.',
  ariaLabel = 'Search options',
  showCategoryFilter = true,
  maxHeightClass = 'max-h-60',
}) {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('ALL');

  const categories = useMemo(() => {
    if (!showCategoryFilter) return [];
    const seen = new Map();
    items.forEach((item) => {
      if (item.category && !seen.has(item.category)) {
        seen.set(item.category, item.categoryLabel || item.category);
      }
    });
    return Array.from(seen.entries()).map(([key, label]) => ({ key, label }));
  }, [items, showCategoryFilter]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (activeCategory !== 'ALL' && item.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.originalName || '').toLowerCase().includes(q) ||
        (item.categoryLabel || item.category || '').toLowerCase().includes(q) ||
        (item.originalCategory || '').toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q)
      );
    });
  }, [items, query, activeCategory]);

  const selectedItems = useMemo(
    () => items.filter((item) => selectedSet.has(item.id)),
    [items, selectedSet]
  );

  return (
    <div className="space-y-3">
      {/* Selected summary pills */}
      {selectedItems.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" aria-label={t('attrUi.selectedItemsAria', 'Selected items')}>
          {selectedItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onToggle(item.id)}
              className="inline-flex items-center gap-1 rounded-md border border-[#0A66C2]/30 bg-[#EEF5FC] px-2.5 py-1 text-xs font-medium text-[#0F2942] transition-colors hover:bg-blue-100 cursor-pointer"
            >
              <span>{item.name}</span>
              <X className="h-3 w-3 text-[#0A66C2]" aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : null}

      {/* Search & optional category filter */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={ariaLabel}
            className="block w-full rounded-lg border border-slate-300 bg-white py-2 ps-9 pe-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('buttons.clearSearch', 'Clear search')}
              className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {categories.length > 0 ? (
          <select
            aria-label={t('jobs.categoryLabel', 'Filter by category')}
            value={activeCategory}
            onChange={(e) => setActiveCategory(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20 sm:w-52"
          >
            <option value="ALL">
              {t('common.all', 'All')} ({items.length})
            </option>
            {categories.map((cat) => (
              <option key={cat.key} value={cat.key}>
                {cat.label}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {/* Options list */}
      <div className={cn('overflow-y-auto rounded-lg border border-slate-200 bg-white p-2', maxHeightClass)}>
        {filteredItems.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">{emptyMessage}</p>
        ) : (
          <div className="grid gap-1.5 sm:grid-cols-2">
            {filteredItems.map((item) => {
              const isSelected = selectedSet.has(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onToggle(item.id)}
                  aria-pressed={isSelected}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-start text-xs transition-colors cursor-pointer',
                    isSelected
                      ? 'border-[#0A66C2] bg-[#EEF5FC] text-[#0F2942]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{item.name}</span>
                    {item.categoryLabel || item.category ? (
                      <span className="block truncate text-[11px] text-slate-500">
                        {item.categoryLabel || item.category}
                      </span>
                    ) : null}
                  </span>
                  <span
                    className={cn(
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                      isSelected
                        ? 'border-[#0A66C2] bg-[#0A66C2] text-white'
                        : 'border-slate-300 bg-white'
                    )}
                  >
                    {isSelected ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
