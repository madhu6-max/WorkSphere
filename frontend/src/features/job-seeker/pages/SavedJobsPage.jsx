import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Bookmark, GitCompare, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../../../shared/components/common/Button';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { JobCard } from '../../jobs/components/JobCard';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  addJobToComparison,
  fetchComparisonJobIds,
  removeJobFromComparison,
} from '../../jobs/services/comparisonService';
import {
  fetchJobCatalogues,
  fetchSavedJobs,
  unsaveJob,
} from '../../jobs/services/jobService';
import { buildCurrencyMap } from '../../../shared/utils/formatters';

/**
 * Worker Saved Jobs (/saved-jobs) connected to public.saved_jobs and job_comparisons.
 */
export function SavedJobsPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const userId = user?.id;
  const [savedRows, setSavedRows] = useState([]);
  const [currencies, setCurrencies] = useState([]);
  const [comparisonIds, setComparisonIds] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [removingMap, setRemovingMap] = useState({});
  const [comparingMap, setComparingMap] = useState({});

  useEffect(() => {
    let active = true;
    if (!userId) return undefined;

    Promise.all([
      fetchSavedJobs(userId),
      fetchJobCatalogues(),
      fetchComparisonJobIds(userId),
    ])
      .then(([rows, catalogues, compareIds]) => {
        if (!active) return;
        setSavedRows(rows);
        setCurrencies(catalogues.currencies || []);
        setComparisonIds(compareIds || []);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'Unable to load saved jobs.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const currencyMap = useMemo(() => buildCurrencyMap(currencies), [currencies]);

  const compareSet = useMemo(() => new Set(comparisonIds), [comparisonIds]);

  const handleUnsave = async (jobId) => {
    if (!userId) return;
    setError('');
    setRemovingMap((prev) => ({ ...prev, [jobId]: true }));
    try {
      await unsaveJob(userId, jobId);
      setSavedRows((prev) => prev.filter((row) => row.job_id !== jobId));
    } catch (err) {
      setError(err?.message || 'Unable to remove saved job.');
    } finally {
      setRemovingMap((prev) => ({ ...prev, [jobId]: false }));
    }
  };

  const handleToggleCompare = async (jobId, currentlyCompared) => {
    if (!userId) return;
    setError('');
    setComparingMap((prev) => ({ ...prev, [jobId]: true }));
    try {
      if (currentlyCompared) {
        await removeJobFromComparison(jobId, userId);
        setComparisonIds((prev) => prev.filter((id) => id !== jobId));
      } else {
        await addJobToComparison(jobId, userId);
        setComparisonIds((prev) => (prev.includes(jobId) ? prev : [...prev, jobId]));
      }
    } catch (err) {
      setError(err?.message || 'Unable to update comparison list.');
    } finally {
      setComparingMap((prev) => ({ ...prev, [jobId]: false }));
    }
  };

  if (isLoading) {
    return <LoadingState fullHeight label={t('savedJobs.loading', 'Loading your saved jobs...')} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('savedJobs.pageTitle', 'Saved Jobs')}
        description={t('savedJobs.pageSubtitle', 'Opportunities you bookmarked for later review.')}
        actions={
          <>
            {comparisonIds.length > 0 ? (
              <Link to="/compare">
                <Button variant="primary" size="sm" leftIcon={GitCompare}>
                  {t('buttons.compare', 'Compare')} ({comparisonIds.length})
                </Button>
              </Link>
            ) : null}
            <Link to="/jobs">
              <Button variant="outline" size="sm" leftIcon={Search}>
                {t('savedJobs.findMore', 'Find More Jobs')}
              </Button>
            </Link>
          </>
        }
      />

      {error ? (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      {savedRows.length === 0 ? (
        <EmptyState
          icon={Bookmark}
          title={t('savedJobs.emptyTitle', 'No saved jobs yet')}
          description={t('savedJobs.emptyDesc', 'Bookmark any job from Job Search or Job Details to keep track of it here.')}
          action={
            <Link to="/jobs">
              <Button variant="primary" size="sm" leftIcon={Search}>
                {t('buttons.browseJobs', 'Browse Jobs')}
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {savedRows.map((row) => (
            <JobCard
              key={row.id}
              job={row.jobs}
              currencyMap={currencyMap}
              isSaved
              isSavingToggle={Boolean(removingMap[row.job_id])}
              onToggleSave={handleUnsave}
              isCompared={compareSet.has(row.job_id)}
              isComparisonToggle={Boolean(comparingMap[row.job_id])}
              onToggleCompare={handleToggleCompare}
            />
          ))}
        </div>
      )}
    </div>
  );
}
