import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Briefcase,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { AdminAnalyticsPanel } from '../../admin/components/AdminAnalyticsPanel';
import { DateRangeFilterBar } from '../../../shared/components/analytics/AnalyticsCharts';
import { RecruiterAnalyticsPanel } from '../../recruiter/components/RecruiterAnalyticsPanel';
import { WorkerAnalyticsPanel } from '../components/WorkerAnalyticsPanel';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { useWorkspaceRole } from '../../../shared/hooks/useWorkspaceRole';
import {
  fetchAdminAnalytics,
  fetchRecruiterAnalytics,
  fetchWorkerAnalytics,
} from '../services/analyticsService';
import { resolveDateRange } from '../utils/analyticsUtils';
import { cn } from '../../../shared/utils/cn';

/**
 * Single-view Analytics & Insights Workspace (/analytics) supporting strict
 * role-separated Worker, Recruiter, and Platform Admin views.
 */
export function AnalyticsPage() {
  const {
    user,
    isOnboardingComplete,
    hasWorkerRole,
    hasRecruiterRole,
    isAdmin,
  } = useAuth();
  const { activeRole } = useWorkspaceRole();
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const userId = user?.id ?? null;

  const availableViews = useMemo(() => {
    const list = [];
    if (hasWorkerRole) {
      list.push({
        key: 'worker',
        label: t('analytics.workerTab', 'Worker Analytics'),
        icon: UserCheck,
      });
    }
    if (hasRecruiterRole) {
      list.push({
        key: 'recruiter',
        label: t('analytics.recruiterTab', 'Recruiter Analytics'),
        icon: Briefcase,
      });
    }
    if (isAdmin) {
      list.push({
        key: 'admin',
        label: t('analytics.adminTab', 'Platform Admin Analytics'),
        icon: ShieldCheck,
      });
    }
    return list;
  }, [hasWorkerRole, hasRecruiterRole, isAdmin, t]);

  const requestedView = searchParams.get('view');
  const preferredDefault =
    activeRole === 'RECRUITER' && hasRecruiterRole
      ? 'recruiter'
      : hasWorkerRole
      ? 'worker'
      : hasRecruiterRole
      ? 'recruiter'
      : isAdmin
      ? 'admin'
      : 'worker';

  const activeView = availableViews.some((v) => v.key === requestedView)
    ? requestedView
    : availableViews.some((v) => v.key === preferredDefault)
    ? preferredDefault
    : availableViews[0]?.key || 'none';

  const [rangeState, setRangeState] = useState({
    preset: '30d',
    fromDate: '',
    toDate: '',
  });
  const resolvedRange = useMemo(() => resolveDateRange(rangeState), [rangeState]);

  const [analyticsData, setAnalyticsData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const fetchForCurrentView = useCallback(() => {
    if (!userId || activeView === 'none') {
      return Promise.resolve(null);
    }
    if (activeView === 'worker') {
      return fetchWorkerAnalytics(userId, resolvedRange);
    }
    if (activeView === 'recruiter') {
      return fetchRecruiterAnalytics(userId, resolvedRange);
    }
    if (activeView === 'admin') {
      return fetchAdminAnalytics(resolvedRange);
    }
    return Promise.resolve(null);
  }, [userId, activeView, resolvedRange]);

  useEffect(() => {
    let active = true;
    fetchForCurrentView()
      .then((result) => {
        if (!active) return;
        setAnalyticsData(result);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'Unable to load analytics data.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchForCurrentView, refreshTick]);

  if (!isOnboardingComplete && !isAdmin) {
    return <Navigate to="/onboarding" replace />;
  }

  const handleSelectView = (viewKey) => {
    setIsLoading(true);
    setError('');
    setAnalyticsData(null);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('view', viewKey);
    setSearchParams(nextParams, { replace: true });
  };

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

  const filterBar = (
    <DateRangeFilterBar
      preset={rangeState.preset}
      fromDate={rangeState.fromDate}
      toDate={rangeState.toDate}
      onChangeRange={handleChangeRange}
      onRefresh={handleRefresh}
      isRefreshing={isLoading}
      scopeBadge={
        analyticsData?.scope ? (
          <Badge variant="neutral">{analyticsData.scope}</Badge>
        ) : null
      }
    />
  );

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title={t('analytics.pageTitle', 'Analytics & Insights')}
        description={t(
          'analytics.pageSubtitle',
          'Track your activity, progress and opportunities in one place.'
        )}
        badge={
          activeView !== 'none' ? (
            <Badge variant="navy">
              {activeView === 'admin'
                ? 'ADMIN'
                : activeView === 'recruiter'
                ? 'RECRUITER'
                : 'WORKER'}
            </Badge>
          ) : null
        }
      />

      {availableViews.length > 1 ? (
        <div
          className="flex flex-wrap gap-2 border-b border-[var(--ws-border-subtle)] pb-3"
          role="tablist"
          aria-label={t('attrUi.analyticsPerspectivesAria', 'Analytics role perspectives')}
        >
          {availableViews.map((view) => {
            const Icon = view.icon;
            const isSelected = activeView === view.key;
            return (
              <button
                key={view.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleSelectView(view.key)}
                className={cn(
                  'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer',
                  isSelected
                    ? 'bg-[var(--ws-accent)] text-white'
                    : 'border border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]'
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{view.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {availableViews.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title={t('analytics.emptyRoleTitle', 'No analytics role enabled')}
          description={t(
            'analytics.emptyRoleDesc',
            'Enable a Worker or Recruiter role in onboarding to view your activity analytics.'
          )}
        />
      ) : (
        <>
          {error ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-4 text-sm text-[var(--ws-danger-text)]"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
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
              label={t('analytics.loading', 'Loading analytics and calculations...')}
            />
          ) : analyticsData ? (
            <div className="min-w-0">
              {activeView === 'worker' ? (
                <WorkerAnalyticsPanel
                  key="worker"
                  data={analyticsData}
                  dateRangeLabel={resolvedRange.label}
                  filterBar={filterBar}
                />
              ) : null}
              {activeView === 'recruiter' ? (
                <RecruiterAnalyticsPanel
                  key="recruiter"
                  data={analyticsData}
                  dateRangeLabel={resolvedRange.label}
                  filterBar={filterBar}
                />
              ) : null}
              {activeView === 'admin' ? (
                <AdminAnalyticsPanel
                  key="admin"
                  data={analyticsData}
                  dateRangeLabel={resolvedRange.label}
                  filterBar={filterBar}
                />
              ) : null}
            </div>
          ) : !error ? (
            <EmptyState
              icon={BarChart3}
              title={t('attrUi.noAnalyticsTitle', 'No analytics available')}
              description={t(
                'attrUi.noAnalyticsDesc',
                'Refresh or choose a wider date range to inspect platform metrics.'
              )}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
