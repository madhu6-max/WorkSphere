import { useEffect, useMemo, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { fetchAdminAnalytics } from '../../job-seeker/services/analyticsService';
import { resolveDateRange } from '../../job-seeker/utils/analyticsUtils';
import { AdminAnalyticsPanel } from './AdminAnalyticsPanel';
import { DateRangeFilterBar } from '../../../shared/components/analytics/AnalyticsCharts';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { LoadingState } from '../../../shared/components/common/LoadingState';

/**
 * Platform Analytics section embedded inside the Admin Console (/admin).
 */
export function AdminAnalyticsSection() {
  const { t } = useLanguage();
  const [rangeState, setRangeState] = useState({
    preset: '30d',
    fromDate: '',
    toDate: '',
  });
  const resolvedRange = useMemo(() => resolveDateRange(rangeState), [rangeState]);
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let active = true;
    fetchAdminAnalytics(resolvedRange)
      .then((result) => {
        if (!active) return;
        setData(result);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err?.message ||
            t('analyticsExtra.loadPlatformError', 'Unable to load platform analytics.')
        );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [resolvedRange, refreshTick, t]);

  const handleChangeRange = (nextRange) => {
    setIsLoading(true);
    setError('');
    setRangeState(nextRange);
  };

  const handleRefresh = () => {
    setIsLoading(true);
    setError('');
    setRefreshTick((c) => c + 1);
  };

  return (
    <div className="space-y-6">
      <DateRangeFilterBar
        preset={rangeState.preset}
        fromDate={rangeState.fromDate}
        toDate={rangeState.toDate}
        onChangeRange={handleChangeRange}
        onRefresh={handleRefresh}
        isRefreshing={isLoading}
        scopeBadge={
          data?.scope ? (
            <Badge variant={data.scope === 'PLATFORM_WIDE' ? 'success' : 'warning'}>
              {data.scope}
            </Badge>
          ) : null
        }
      />

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <p>{error}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
          >
            {t('buttons.retry', 'Retry')}
          </Button>
        </div>
      ) : null}

      {isLoading ? (
        <LoadingState
          fullHeight
          label={t(
            'analyticsExtra.calculatingPlatform',
            'Calculating platform analytics...'
          )}
        />
      ) : (
        <AdminAnalyticsPanel data={data} dateRangeLabel={resolvedRange.label} />
      )}
    </div>
  );
}
