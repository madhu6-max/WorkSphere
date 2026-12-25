import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { Button } from '../../../shared/components/common/Button';

/**
 * Shared accessible pagination footer for Admin tables and queues.
 */
export function AdminPagination({
  page,
  totalItems,
  pageSize = 10,
  onPageChange,
}) {
  const { t } = useLanguage();
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
      <span>
        {t(
          'common.pageOfRecords',
          'Page {page} of {totalPages} ({totalItems} records)',
          { page, totalPages, totalItems }
        )}
      </span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={ChevronLeft}
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
        >
          {t('common.previous', 'Previous')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          rightIcon={ChevronRight}
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
        >
          {t('common.next', 'Next')}
        </Button>
      </div>
    </div>
  );
}
