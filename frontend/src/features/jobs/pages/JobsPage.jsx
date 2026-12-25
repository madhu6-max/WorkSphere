import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Clock,
  GitCompare,
  Info,
  Loader2,
  MapPin,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { WorkerSearchAssistant } from '../../ai-agent/components/WorkerSearchAssistant';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { EmptyState } from '../../../shared/components/common/EmptyState';
import { Input } from '../../../shared/components/common/Input';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { SearchableSelect } from '../../../shared/components/common/SearchableSelect';
import { Select } from '../../../shared/components/common/Select';
import { ContextualHelp } from '../../help-support/components/ContextualHelp';
import { JobSearchForm } from '../components/JobSearchForm';
import { JobCard } from '../components/JobCard';
import { clearWorldwideMapCache } from '../services/worldwideMapService';
import { createJobsRealtimeSubscription } from '../services/jobsRealtimeService';
import { useAuth } from '../../auth/hooks/useAuth';

const LazyWorldwideJobMap = lazy(() =>
  import('../components/WorldwideJobMap').then((m) => ({ default: m.WorldwideJobMap }))
);
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  MAX_COMPARISON_JOBS,
  addJobToComparison,
  fetchComparisonJobIds,
  removeJobFromComparison,
} from '../services/comparisonService';
import {
  JOB_EMPLOYMENT_TYPES,
  JOB_PAYMENT_FREQUENCIES,
  JOB_WORK_MODES,
  fetchJobCatalogues,
  fetchSavedJobIds,
  fetchUrgentOpenJobs,
  saveJob,
  searchPublishedJobs,
  unsaveJob,
} from '../services/jobService';
import { fetchWorkerMatchingContext } from '../services/matchingService';
import {
  buildCurrencyMap,
  formatDate,
  formatEnumLabel,
  formatJobLocation,
  formatSalaryRange,
} from '../../../shared/utils/formatters';
import { computeJobMatch } from '../utils/jobMatching';
import {
  localizeCountryName,
  localizeCurrencyName,
  localizeJobCategory,
} from '../../../shared/utils/referenceLocalization';
import { formatJobScheduleSummary } from '../utils/scheduleUtils';

const PAGE_SIZE = 10;

/**
 * Worker Job Discovery (/jobs) with full filters, matching score & filters,
 * automatic recent search history, and job comparison (public.job_comparisons).
 */
export function JobsPage() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const userId = user?.id;
  const [searchParams, setSearchParams] = useSearchParams();

  const [showFilters, setShowFilters] = useState(false);
  const [showSearchAssistant, setShowSearchAssistant] = useState(false);
  const [showMapView, setShowMapView] = useState(false);
  const [catalogues, setCatalogues] = useState({
    categories: [],
    countries: [],
    currencies: [],
  });
  const [matchContext, setMatchContext] = useState(null);

  const [jobsState, setJobsState] = useState({
    loadedKey: null,
    jobs: [],
    totalCount: 0,
    error: '',
  });
  const [savedJobIds, setSavedJobIds] = useState([]);
  const [urgentOpenJobs, setUrgentOpenJobs] = useState([]);
  const [comparisonJobIds, setComparisonJobIds] = useState([]);
  const [savingMap, setSavingMap] = useState({});
  const [comparingMap, setComparingMap] = useState({});
  const [actionError, setActionError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [appendedJobs, setAppendedJobs] = useState({ baseKey: null, items: [] });
  const [loadingMore, setLoadingMore] = useState(false);

  const filters = useMemo(
    () => ({
      q: searchParams.get('q') || '',
      location: searchParams.get('location') || '',
      categoryId: searchParams.get('categoryId') || '',
      categoryName: searchParams.get('category') || '',
      countryCode: searchParams.get('country') || '',
      stateRegion: searchParams.get('state') || '',
      city: searchParams.get('city') || '',
      locality: searchParams.get('locality') || '',
      postalCode: searchParams.get('postalCode') || '',
      employmentType: searchParams.get('employmentType') || '',
      workMode: searchParams.get('workMode') || '',
      remoteScope: searchParams.get('remoteScope') || '',
      salaryMin: searchParams.get('salaryMin') || '',
      salaryMax: searchParams.get('salaryMax') || '',
      targetCurrency: searchParams.get('targetCurrency') || '',
      disclosedSalaryOnly: searchParams.get('disclosedSalary') === 'true',
      paymentFrequency: searchParams.get('paymentFrequency') || '',
      urgentOnly: searchParams.get('urgent') === 'true',
      datePosted: searchParams.get('datePosted') || '',
      experience: searchParams.get('exp') || '',
      qualification: searchParams.get('qual') || '',
      shift: searchParams.get('shift') || '',
      discovery: searchParams.get('discovery') || '',
      minMatch: searchParams.get('minMatch') || '',
      requireSkillsMatch: searchParams.get('skillsMatch') === 'true',
      requireLocationCompat: searchParams.get('locationCompat') === 'true',
      requireSalaryCompat: searchParams.get('salaryCompat') === 'true',
      requireTypeCompat: searchParams.get('typeCompat') === 'true',
      requireAvailCompat: searchParams.get('availCompat') === 'true',
      sortBy: searchParams.get('sort') || 'newest',
      page: Math.max(1, Number(searchParams.get('page')) || 1),
    }),
    [searchParams]
  );

  // Clear worldwide map aggregate cache whenever user changes (prevents cross-account reuse)
  useEffect(() => {
    clearWorldwideMapCache();
  }, [userId]);

  // Real-time job updates: refresh Find Jobs results automatically while preserving filters/page
  useEffect(() => {
    return createJobsRealtimeSubscription({
      channelName: `worksphere-jobs-list-sync-${userId || 'guest'}`,
      onJobsChanged: () => {
        setReloadTick((n) => n + 1);
      },
    });
  }, [userId]);

  // Load catalogues, saved jobs, comparisons, matching context, and urgent jobs
  useEffect(() => {
    let active = true;

    Promise.all([
      fetchJobCatalogues(),
      userId ? fetchSavedJobIds(userId) : Promise.resolve([]),
      userId ? fetchComparisonJobIds(userId) : Promise.resolve([]),
      userId ? fetchWorkerMatchingContext(userId) : Promise.resolve(null),
      fetchUrgentOpenJobs({ excludeRecruiterId: userId || '', limit: 4 }),
    ])
      .then(([catData, savedIds, compareIds, mContext, urgentJobs]) => {
        if (!active) return;
        setCatalogues({
          categories: catData.categories,
          countries: catData.countries,
          currencies: catData.currencies,
        });
        setSavedJobIds(savedIds);
        setComparisonJobIds(compareIds);
        setMatchContext(mContext);
        setUrgentOpenJobs(urgentJobs);
      })
      .catch(() => {
        // Non-blocking
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const usesMatchEngineFilterOrSort = Boolean(
    filters.sortBy === 'best_match' ||
      filters.minMatch ||
      filters.requireSkillsMatch ||
      filters.requireLocationCompat ||
      filters.requireSalaryCompat ||
      filters.requireTypeCompat ||
      filters.requireAvailCompat
  );

  const effectiveMatchContext = useMemo(() => {
    if (!matchContext) return null;
    return {
      ...matchContext,
      targetMinSalary: filters.salaryMin,
      targetCurrency: filters.targetCurrency || matchContext.workerCurrency,

    };
  }, [matchContext, filters.salaryMin, filters.targetCurrency]);

  const filterKey = useMemo(
    () =>
      JSON.stringify({
        filters,
        userId: userId || '',
        hasContext: Boolean(effectiveMatchContext),
        targetMinSalary: effectiveMatchContext?.targetMinSalary || '',
        targetCurrency: effectiveMatchContext?.targetCurrency || '',
        reloadTick,
      }),
    [filters, userId, effectiveMatchContext, reloadTick]
  );

  useEffect(() => {
    let active = true;

    searchPublishedJobs({
      ...filters,
      currencyCode: filters.targetCurrency || '',
      excludeRecruiterId: userId || '',
      excludeUnavailable: true,
      pageSize: PAGE_SIZE,
      skipPagination: usesMatchEngineFilterOrSort,
    })
      .then(({ jobs, totalCount }) => {
        if (!active) return;

        if (!usesMatchEngineFilterOrSort || !effectiveMatchContext) {
          setJobsState({
            loadedKey: filterKey,
            jobs: jobs.map((job) => ({
              job,
              match: effectiveMatchContext
                ? computeJobMatch(job, effectiveMatchContext)
                : null,
            })),
            totalCount,
            error: '',
          });
          return;
        }

        // Compute match scores and apply matching filters/sort
        let scored = jobs.map((job) => ({
          job,
          match: effectiveMatchContext
            ? computeJobMatch(job, effectiveMatchContext)
            : null,
        }));

        if (filters.minMatch !== '' && Number.isFinite(Number(filters.minMatch))) {
          const threshold = Number(filters.minMatch);
          scored = scored.filter(({ match }) => (match?.totalScore || 0) >= threshold);
        }
        if (filters.requireSkillsMatch) {
          scored = scored.filter(({ match }) => (match?.factors.S.score || 0) > 0);
        }
        if (filters.requireLocationCompat) {
          scored = scored.filter(({ match }) => (match?.factors.L.score || 0) >= 50);
        }
        if (filters.requireSalaryCompat) {
          scored = scored.filter(({ match }) => (match?.factors.P.score || 0) >= 50);
        }
        if (filters.requireTypeCompat) {
          scored = scored.filter(({ match }) => (match?.factors.T.score || 0) === 100);
        }
        if (filters.requireAvailCompat) {
          scored = scored.filter(({ match }) => (match?.factors.A.score || 0) >= 50);
        }

        if (filters.sortBy === 'best_match') {
          scored.sort((a, b) => {
            if ((b.match?.totalScore || 0) !== (a.match?.totalScore || 0)) {
              return (b.match?.totalScore || 0) - (a.match?.totalScore || 0);
            }
            if ((b.match?.factors?.S?.score || 0) !== (a.match?.factors?.S?.score || 0)) {
              return (b.match?.factors?.S?.score || 0) - (a.match?.factors?.S?.score || 0);
            }
            if (
              (b.match?.matchedInterests?.length || 0) !==
              (a.match?.matchedInterests?.length || 0)
            ) {
              return (
                (b.match?.matchedInterests?.length || 0) -
                (a.match?.matchedInterests?.length || 0)
              );
            }
            if (Boolean(b.job.urgent) !== Boolean(a.job.urgent)) {
              return b.job.urgent ? 1 : -1;
            }
            return 0;
          });
        } else if (filters.sortBy === 'urgent_first') {
          scored.sort((a, b) => {
            if (Boolean(b.job.urgent) !== Boolean(a.job.urgent)) {
              return b.job.urgent ? 1 : -1;
            }
            return (b.match?.totalScore || 0) - (a.match?.totalScore || 0);
          });
        }

        if (filters.datePosted) {
          const msMap = {
            '24h': 24 * 60 * 60 * 1000,
            '7d': 7 * 24 * 60 * 60 * 1000,
            '30d': 30 * 24 * 60 * 60 * 1000,
          };
          const maxAgeMs = msMap[filters.datePosted];
          if (maxAgeMs) {
            const cutoff = Date.now() - maxAgeMs;
            scored = scored.filter((item) => {
              const ts = new Date(item.job.published_at || item.job.created_at || 0).getTime();
              return Number.isFinite(ts) && ts >= cutoff;
            });
          }
        }

        const filteredTotal = scored.length;
        const startIdx = (filters.page - 1) * PAGE_SIZE;
        const paged = scored.slice(startIdx, startIdx + PAGE_SIZE);

        setJobsState({
          loadedKey: filterKey,
          jobs: paged,
          totalCount: filteredTotal,
          error: '',
        });
      })
      .catch((error) => {
        if (!active) return;
        setJobsState({
          loadedKey: filterKey,
          jobs: [],
          totalCount: 0,
          error: error?.message || 'Unable to load published jobs.',
        });
      });

    return () => {
      active = false;
    };
  }, [
    filters,
    filterKey,
    userId,
    usesMatchEngineFilterOrSort,
    effectiveMatchContext,
  ]);

  const isJobsLoading = jobsState.loadedKey !== filterKey;

  const currencyMap = useMemo(
    () => buildCurrencyMap(catalogues.currencies),
    [catalogues.currencies]
  );

  const updateParams = useCallback(
    (updates, resetPage = true) => {
      const next = new URLSearchParams(searchParams);
      Object.entries(updates).forEach(([key, val]) => {
        if (val === '' || val === null || val === undefined || val === false) {
          next.delete(key);
        } else {
          next.set(key, String(val));
        }
      });
      if (resetPage) {
        next.delete('page');
      }
      setSearchParams(next);
    },
    [searchParams, setSearchParams]
  );

  const clearAllFilters = () => {
    setSearchParams({});
  };

  const handleToggleSave = async (jobId, currentlySaved) => {
    if (!userId) return;
    setActionError('');
    setSavingMap((prev) => ({ ...prev, [jobId]: true }));
    try {
      if (currentlySaved) {
        await unsaveJob(userId, jobId);
        setSavedJobIds((prev) => prev.filter((id) => id !== jobId));
      } else {
        await saveJob(userId, jobId);
        setSavedJobIds((prev) => (prev.includes(jobId) ? prev : [...prev, jobId]));
      }
    } catch (error) {
      setActionError(error?.message || 'Unable to update saved job.');
    } finally {
      setSavingMap((prev) => ({ ...prev, [jobId]: false }));
    }
  };

  const handleToggleCompare = async (jobId, currentlyCompared) => {
    if (!userId) return;
    setActionError('');
    setComparingMap((prev) => ({ ...prev, [jobId]: true }));
    try {
      if (currentlyCompared) {
        await removeJobFromComparison(jobId, userId);
        setComparisonJobIds((prev) => prev.filter((id) => id !== jobId));
      } else {
        await addJobToComparison(jobId, userId);
        setComparisonJobIds((prev) => (prev.includes(jobId) ? prev : [...prev, jobId]));
      }
    } catch (error) {
      setActionError(error?.message || 'Unable to update comparison list.');
    } finally {
      setComparingMap((prev) => ({ ...prev, [jobId]: false }));
    }
  };

  const handleLoadMore = async () => {
    if (loadingMore || isJobsLoading) return;
    const extraCount = appendedJobs.baseKey === filterKey ? appendedJobs.items.length : 0;
    const nextPage = filters.page + Math.floor((extraCount + PAGE_SIZE - 1) / PAGE_SIZE) + 1;
    setLoadingMore(true);
    try {
      const { jobs: moreJobs } = await searchPublishedJobs({
        ...filters,
        currencyCode: filters.targetCurrency || '',
        excludeRecruiterId: userId || '',
        excludeUnavailable: true,
        page: nextPage,
        pageSize: PAGE_SIZE,
        skipPagination: false,
      });
      setAppendedJobs((prev) => {
        const existing = prev.baseKey === filterKey ? prev.items : [];
        const seen = new Set([...jobsState.jobs, ...existing].map((entry) => entry.job.id));
        const additions = [];
        for (const job of moreJobs) {
          if (!seen.has(job.id)) {
            seen.add(job.id);
            additions.push({
              job,
              match: effectiveMatchContext ? computeJobMatch(job, effectiveMatchContext) : null,
            });
          }
        }
        return { baseKey: filterKey, items: [...existing, ...additions] };
      });
    } catch (err) {
      setActionError(err?.message || t('jobs.loadMoreError', 'Unable to load more jobs.'));
    } finally {
      setLoadingMore(false);
    }
  };

  const displayedJobItems = useMemo(() => {
    const extra = appendedJobs.baseKey === filterKey ? appendedJobs.items : [];
    if (extra.length === 0) return jobsState.jobs;
    const seen = new Set();
    const merged = [];
    for (const entry of [...jobsState.jobs, ...extra]) {
      if (seen.has(entry.job.id)) continue;
      seen.add(entry.job.id);
      merged.push(entry);
    }
    return merged;
  }, [jobsState.jobs, appendedJobs, filterKey]);

  const totalPages = Math.max(1, Math.ceil(jobsState.totalCount / PAGE_SIZE));
  const savedSet = useMemo(() => new Set(savedJobIds), [savedJobIds]);
  const compareSet = useMemo(() => new Set(comparisonJobIds), [comparisonJobIds]);

  const activeFilterCount = [
    filters.categoryId || filters.categoryName,
    filters.countryCode,
    filters.stateRegion,
    filters.city,
    filters.locality,
    filters.employmentType,
    filters.workMode,
    filters.remoteScope,
    filters.salaryMin,
    filters.salaryMax,
    filters.targetCurrency,
    filters.disclosedSalaryOnly,
    filters.paymentFrequency,
    filters.urgentOnly,
    filters.datePosted,
    filters.experience,
    filters.qualification,
    filters.shift,
    filters.discovery,
    filters.minMatch,
    filters.requireSkillsMatch,
    filters.requireLocationCompat,
    filters.requireSalaryCompat,
    filters.requireTypeCompat,
    filters.requireAvailCompat,
  ].filter(Boolean).length;

  if (searchParams.get('nearby') === '1') {
    return <Navigate to="/jobs/nearby" replace />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('jobs.pageTitle', 'Find Jobs')}
        description={t(
          'jobs.pageSubtitle',
          'Search published jobs with WORKSPHERE smart matching, recent searches, and side-by-side comparison.'
        )}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              leftIcon={Sparkles}
              onClick={() => setShowSearchAssistant((prev) => !prev)}
            >
              {showSearchAssistant
                ? t('jobs.hideAssistantBtn', 'Hide Assistant')
                : t('jobs.plainLanguageBtn', 'Plain-Language Search')}
            </Button>
            <Button
              variant={filters.urgentOnly ? 'primary' : 'outline'}
              size="sm"
              leftIcon={Zap}
              aria-pressed={filters.urgentOnly}
              onClick={() => updateParams({ urgent: filters.urgentOnly ? '' : 'true' })}
            >
              {t('jobs.urgentOnlyLabel', 'Urgent Jobs')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              leftIcon={SlidersHorizontal}
              onClick={() => setShowFilters((prev) => !prev)}
            >
              {t('jobs.filtersTitle', 'Filters')}
              {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </Button>
          </>
        }
      />

      {/* Comparison Status Bar */}
      {comparisonJobIds.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#0F2942]/20 bg-[#EEF5FC] px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-[#0F2942]">
            <GitCompare className="h-4 w-4 text-[#0A66C2]" aria-hidden="true" />
            <span>
              <strong>
                {comparisonJobIds.length} / {MAX_COMPARISON_JOBS}
              </strong>{' '}
              jobs selected for side-by-side comparison.
            </span>
          </div>
          <Link to="/compare">
            <Button variant="primary" size="sm">
              {t('jobs.compareNow', 'Compare Now')}
            </Button>
          </Link>
        </div>
      ) : null}

      {showSearchAssistant ? (
        <WorkerSearchAssistant
          categoriesCatalogue={catalogues.categories}
          workerContext={matchContext}
          onApplyFilters={(pf) => {
            updateParams({
              q: pf.q || '',
              location: '',
              categoryId: pf.categoryId || '',
              employmentType: pf.employmentType || '',
              workMode: pf.workMode || '',
              city: pf.city || '',
              salaryMin: pf.salaryMin || '',
              salaryMax: pf.salaryMax || '',
              targetCurrency: pf.targetCurrency || '',
              paymentFrequency: pf.paymentFrequency || '',
              urgent: pf.urgentOnly ? 'true' : '',
              skillsMatch: pf.requireSkillsMatch ? 'true' : '',
              locationCompat: pf.requireLocationCompat ? 'true' : '',
              availCompat: pf.requireAvailCompat ? 'true' : '',
              sort: pf.sortBy || 'best_match',
            });
            setShowFilters(true);
          }}
        />
      ) : null}

      <JobSearchForm
        key={`${filters.q}-${filters.location}`}
        initialQuery={filters.q}
        initialLocation={filters.location}
        userId={userId}
        enableRecentSearches
        onSearch={({ q, location }) => updateParams({ q, location })}
      />

      {/* Dedicated Urgent Jobs Discovery Section */}
      {!filters.urgentOnly && filters.page === 1 && urgentOpenJobs.length > 0 ? (
        <section
          aria-labelledby="urgent-jobs-heading"
          className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="urgent-jobs-heading"
                className="flex items-center gap-1.5 text-sm font-semibold text-[#0F2942]"
              >
                <Zap className="h-4 w-4 text-amber-600" aria-hidden="true" />
                {t('jobs.urgentSectionTitle', 'Urgent Hiring Now')}
              </h2>
              <p className="text-xs text-slate-600">
                {t(
                  'jobs.urgentSectionSubtitle',
                  'Immediate openings prioritized without hiding regular jobs below.'
                )}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => updateParams({ urgent: 'true', sort: 'urgent_first' })}
            >
              {t('jobs.viewAllUrgent', 'Filter urgent only')} →
            </Button>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {urgentOpenJobs.map((uJob) => {
              const uCurrencySym = uJob.currency_code
                ? currencyMap[uJob.currency_code]?.symbol || ''
                : '';
              const uSalary = formatSalaryRange({
                salaryMin: uJob.salary_min,
                salaryMax: uJob.salary_max,
                currencyCode: uJob.currency_code,
                currencySymbol: uCurrencySym,
                paymentFrequency: uJob.payment_frequency,
              });
              const uLoc = formatJobLocation(
                {
                  locality: uJob.locality,
                  city: uJob.city,
                  stateRegion: uJob.state_region,
                  countryCode: uJob.country_code,
                },
                language
              );
              const uVac = Math.max(0, (uJob.vacancies || 1) - (uJob.filled_vacancies || 0));
              const uSched = formatJobScheduleSummary(uJob.job_schedules, uJob.working_hours);

              return (
                <div
                  key={uJob.id}
                  className="flex flex-col justify-between gap-2.5 rounded-lg border border-amber-200/80 bg-white p-3.5"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="warning">{t('jobs.urgentHiringBadge', 'Urgent')}</Badge>
                      {uJob.employment_type ? (
                        <Badge variant="primary">{formatEnumLabel(uJob.employment_type, t)}</Badge>
                      ) : null}
                      {uJob.start_date ? (
                        <Badge variant="neutral">
                          {t('jobs.startsPrefix', 'Starts')} {formatDate(uJob.start_date, language)}
                        </Badge>
                      ) : null}
                    </div>
                    <h3 className="mt-1.5 text-sm font-semibold text-[#0F2942]">
                      <Link to={`/jobs/${uJob.id}`} className="hover:text-[#0A66C2] hover:underline">
                        {uJob.title}
                      </Link>
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-slate-400" aria-hidden="true" />
                        {uLoc}
                      </span>
                      <span className="font-medium text-slate-800">{uSalary}</span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3 text-slate-400" aria-hidden="true" />
                        {uVac} open
                      </span>
                      {uSched ? (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 text-slate-400" aria-hidden="true" />
                          {uSched}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Filters & Smart Matching Panel */}
      {showFilters ? (
        <Card padding="md" className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Select
              name="categoryId"
              label={t('jobs.categoryLabel', 'Job Category')}
              value={filters.categoryId}
              options={[
                { value: '', label: t('jobs.allCategories', 'All categories') },
                ...catalogues.categories.map((c) => ({
                  value: c.id,
                  label: localizeJobCategory(c, language).name,
                })),
              ]}
              onChange={(e) =>
                updateParams({ categoryId: e.target.value, category: '' })
              }
            />

            <Select
              name="employmentType"
              label={t('jobs.employmentTypeLabel', 'Employment Type')}
              value={filters.employmentType}
              options={[
                { value: '', label: t('jobs.anyEmploymentType', 'Any employment type') },
                ...JOB_EMPLOYMENT_TYPES.map((et) => ({
                  value: et,
                  label: formatEnumLabel(et, t),
                })),
              ]}
              onChange={(e) => updateParams({ employmentType: e.target.value })}
            />

            <Select
              name="workMode"
              label={t('jobs.workModeLabel', 'Work Mode')}
              value={filters.workMode}
              options={[
                { value: '', label: t('jobs.anyWorkMode', 'Any work mode') },
                ...JOB_WORK_MODES.map((m) => ({
                  value: m,
                  label: formatEnumLabel(m, t),
                })),
              ]}
              onChange={(e) =>
                updateParams({
                  workMode: e.target.value,
                  remoteScope: e.target.value === 'REMOTE' ? filters.remoteScope : '',
                })
              }
            />

            {filters.workMode === 'REMOTE' ? (
              <Select
                name="remoteScope"
                label={t('jobs.remoteScopeLabel', 'Remote Eligibility')}
                value={filters.remoteScope}
                options={[
                  { value: '', label: t('jobs.remoteScopeAll', 'All remote jobs') },
                  { value: 'country', label: t('jobs.remoteScopeCountry', 'Country / region specified') },
                  { value: 'worldwide', label: t('jobs.remoteScopeWorldwide', 'Worldwide (explicitly stated)') },
                  { value: 'unspecified', label: t('jobs.remoteScopeUnspecified', 'Location unspecified') },
                ]}
                onChange={(e) => updateParams({ remoteScope: e.target.value })}
              />
            ) : null}

            <Select
              name="paymentFrequency"
              label={t('jobs.paymentFreqLabel', 'Payment Frequency')}
              value={filters.paymentFrequency}
              options={[
                { value: '', label: t('jobs.anyFrequency', 'Any frequency') },
                ...JOB_PAYMENT_FREQUENCIES.map((f) => ({
                  value: f,
                  label: formatEnumLabel(f, t),
                })),
              ]}
              onChange={(e) => updateParams({ paymentFrequency: e.target.value })}
            />

            <SearchableSelect
              name="country"
              label={t('jobs.countryLabel', 'Country')}
              value={filters.countryCode}
              placeholder={t('jobs.allCountries', 'All countries')}
              searchPlaceholder={t('location.searchCountryPlaceholder', 'Search country name or ISO code...')}
              options={catalogues.countries.map((c) => ({
                value: c.country_code,
                label: `${localizeCountryName(c, language)} (${c.country_code})`,
                keywords: `${c.country_name || ''} ${c.country_code}`,
              }))}
              onChange={(e) => updateParams({ country: e.target.value })}
            />

            <Input
              name="state"
              label={t('jobs.stateLabel', 'State / Region')}
              placeholder={t('jobs.stateLabel', 'State / Region')}
              value={filters.stateRegion}
              onChange={(e) => updateParams({ state: e.target.value })}
            />

            <Input
              name="city"
              label={t('jobs.cityLabel', 'City')}
              placeholder={t('jobs.cityLabel', 'City')}
              value={filters.city}
              onChange={(e) => updateParams({ city: e.target.value })}
            />

            <Input
              name="locality"
              label={t('jobs.localityLabel', 'Locality / Area')}
              placeholder={t('jobs.localityLabel', 'Locality')}
              value={filters.locality}
              onChange={(e) => updateParams({ locality: e.target.value })}
            />

            <Input
              name="postalCode"
              label={t('location.postalCodeFilterLabel', 'Postal / ZIP Code')}
              placeholder={t('residualUi.postalCodePlaceholder', 'e.g. 500081, SW1A')}
              value={filters.postalCode}
              onChange={(e) => updateParams({ postalCode: e.target.value })}
            />

            <Input
              name="salaryMin"
              type="number"
              min={0}
              label={t('jobs.salaryMinLabel', 'Min Salary')}
              placeholder="15000"
              value={filters.salaryMin}
              onChange={(e) => updateParams({ salaryMin: e.target.value })}
            />

            <Input
              name="salaryMax"
              type="number"
              min={0}
              label={t('jobs.salaryMaxLabel', 'Max Salary')}
              placeholder="80000"
              value={filters.salaryMax}
              onChange={(e) => updateParams({ salaryMax: e.target.value })}
            />

            <SearchableSelect
              name="targetCurrency"
              label={t('jobs.targetCurrencyLabel', 'Target Currency')}
              value={filters.targetCurrency}
              placeholder={matchContext?.workerCurrency || t('common.all', 'All')}
              searchPlaceholder={t('location.searchCurrencyPlaceholder', 'Search by code or currency name (e.g. INR, USD)...')}
              options={catalogues.currencies.map((c) => ({
                value: c.currency_code,
                label: `${c.currency_code} — ${localizeCurrencyName(c, language)}`,
                keywords: `${c.currency_code} ${c.currency_name || ''} ${c.symbol || ''}`,
              }))}
              onChange={(e) => updateParams({ targetCurrency: e.target.value })}
            />

            <Select
              name="minMatch"
              label={t('jobs.minMatchLabel', 'Minimum Match %')}
              value={filters.minMatch}
              options={[
                { value: '', label: t('jobs.anyMatchScore', 'Any match score') },
                { value: '50', label: '50%+' },
                { value: '70', label: '70%+' },
                { value: '80', label: '80%+' },
              ]}
              onChange={(e) => updateParams({ minMatch: e.target.value })}
            />

            <Select
              name="datePosted"
              label={t('marketplace.datePostedLabel', 'Date posted')}
              value={searchParams.get('datePosted') || ''}
              options={[
                { value: '', label: t('marketplace.dateAnyTime', 'Any time') },
                { value: '24h', label: t('marketplace.dateLast24h', 'Last 24 hours') },
                { value: '7d', label: t('marketplace.dateLast7d', 'Last 7 days') },
                { value: '30d', label: t('marketplace.dateLast30d', 'Last 30 days') },
              ]}
              onChange={(e) => updateParams({ datePosted: e.target.value })}
            />

            <Select
              name="qualification"
              label={t('marketplace.qualificationFilterLabel', 'Qualification')}
              value={searchParams.get('qual') || ''}
              options={[
                { value: '', label: t('common.all', 'All') },
                { value: '10th pass', label: t('marketplace.quals.tenth', '10th pass') },
                { value: '12th pass', label: t('marketplace.quals.twelfth', '12th pass') },
                { value: 'ITI', label: t('marketplace.quals.iti', 'ITI') },
                { value: 'Diploma', label: t('marketplace.quals.diploma', 'Diploma') },
                { value: 'Graduate', label: t('marketplace.quals.graduate', 'Graduate') },
                { value: 'Postgraduate', label: t('marketplace.quals.postgraduate', 'Postgraduate') },
              ]}
              onChange={(e) => updateParams({ qual: e.target.value })}
            />

            <Select
              name="experienceQuick"
              label={t('marketplace.experienceFilterLabel', 'Experience')}
              value={filters.experience}
              options={[
                { value: '', label: t('marketplace.anyExperience', 'Any experience') },
                { value: 'fresher', label: t('marketplace.fresher', 'Fresher (0 yrs)') },
                { value: '1-3 years', label: t('marketplace.exp1to3', '1–3 years') },
                { value: '3-5 years', label: t('marketplace.exp3to5', '3–5 years') },
                { value: '5+ years', label: t('marketplace.exp5plus', '5+ years') },
              ]}
              onChange={(e) => updateParams({ exp: e.target.value })}
            />

            <Select
              name="shiftQuick"
              label={t('marketplace.shiftFilterLabel', 'Work shift / schedule')}
              value={filters.shift}
              options={[
                { value: '', label: t('marketplace.anyShift', 'Any shift') },
                { value: 'morning', label: t('marketplace.shiftMorning', 'Morning / Day shift') },
                { value: 'night', label: t('marketplace.shiftNight', 'Night shift') },
                { value: 'weekend', label: t('marketplace.shiftWeekend', 'Weekend / Flexible') },
              ]}
              onChange={(e) => updateParams({ shift: e.target.value })}
            />

            <div className="space-y-2 rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3 sm:col-span-2 lg:col-span-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--ws-text)]">
                  {t('jobs.salaryRangeSliderTitle', 'Salary Range')}
                  {filters.targetCurrency || (filters.countryCode === 'IN' ? 'INR' : '') ? (
                    <span className="ms-1.5 font-normal text-[var(--ws-text-muted)]">
                      ({filters.targetCurrency || 'INR'}
                      {filters.paymentFrequency ? ` · ${formatEnumLabel(filters.paymentFrequency, t)}` : ''})
                    </span>
                  ) : null}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => updateParams({ targetCurrency: 'INR' })}
                    className={`rounded-md border px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                      (filters.targetCurrency || (filters.countryCode === 'IN' ? 'INR' : '')) === 'INR'
                        ? 'border-[var(--ws-accent)] bg-[var(--ws-accent-subtle)] text-[var(--ws-accent-text)]'
                        : 'border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)]'
                    }`}
                  >
                    INR
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateParams({
                        paymentFrequency: filters.paymentFrequency === 'MONTHLY' ? '' : 'MONTHLY',
                      })
                    }
                    className={`rounded-md border px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                      filters.paymentFrequency === 'MONTHLY'
                        ? 'border-[var(--ws-accent)] bg-[var(--ws-accent-subtle)] text-[var(--ws-accent-text)]'
                        : 'border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)]'
                    }`}
                  >
                    {formatEnumLabel('MONTHLY', t)}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateParams({
                        paymentFrequency: filters.paymentFrequency === 'YEARLY' ? '' : 'YEARLY',
                      })
                    }
                    className={`rounded-md border px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                      filters.paymentFrequency === 'YEARLY'
                        ? 'border-[var(--ws-accent)] bg-[var(--ws-accent-subtle)] text-[var(--ws-accent-text)]'
                        : 'border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)]'
                    }`}
                  >
                    {formatEnumLabel('YEARLY', t)}
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-[var(--ws-text-secondary)]">
                    <input
                      type="checkbox"
                      checked={filters.disclosedSalaryOnly}
                      onChange={(e) =>
                        updateParams({ disclosedSalary: e.target.checked ? 'true' : '' })
                      }
                      className="h-3.5 w-3.5 rounded border-[var(--ws-border-strong)]"
                    />
                    <span>{t('jobs.disclosedSalaryOnly', 'Disclosed salary only')}</span>
                  </label>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-[11px] font-medium text-[var(--ws-text-muted)]">
                  <span>
                    {t('jobs.salaryMinLabel', 'Min Salary')}: {filters.salaryMin || '0'}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={filters.paymentFrequency === 'YEARLY' ? 2500000 : 200000}
                    step={filters.paymentFrequency === 'YEARLY' ? 25000 : 2000}
                    value={Number(filters.salaryMin) || 0}
                    aria-label={t('jobs.salaryMinLabel', 'Min Salary')}
                    onChange={(e) =>
                      updateParams({ salaryMin: Number(e.target.value) > 0 ? e.target.value : '' })
                    }
                    className="w-full accent-[var(--ws-accent)]"
                  />
                </label>
                <label className="space-y-1 text-[11px] font-medium text-[var(--ws-text-muted)]">
                  <span>
                    {t('jobs.salaryMaxLabel', 'Max Salary')}:{' '}
                    {filters.salaryMax || t('common.any', 'Any')}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={filters.paymentFrequency === 'YEARLY' ? 2500000 : 200000}
                    step={filters.paymentFrequency === 'YEARLY' ? 25000 : 2000}
                    value={Number(filters.salaryMax) || 0}
                    aria-label={t('jobs.salaryMaxLabel', 'Max Salary')}
                    onChange={(e) =>
                      updateParams({ salaryMax: Number(e.target.value) > 0 ? e.target.value : '' })
                    }
                    className="w-full accent-[var(--ws-accent)]"
                  />
                </label>
              </div>
              <p className="text-[11px] text-[var(--ws-text-muted)]">
                {t(
                  'jobs.salaryCurrencyDisclaimer',
                  'Salary comparisons never invent exchange rates. Select a currency and pay period for exact filtering.'
                )}
              </p>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <div className="mb-2.5 flex items-center gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {t('jobs.smartFiltersTitle', 'Smart Compatibility Filters')}
              </p>
              <ContextualHelp
                title={t('residualUi.smartMatchHelpTitle', 'How WorkSphere Smart Job Matching Works')}
                summary="Scores combine Skills (30%), Location (25%), Pay compatibility (20%, never comparing across mismatched currencies), Employment type (15%), and Availability (10%). Missing profile preferences remain neutral rather than inflating scores."
                helpCategory="finding-jobs"
                label={t('residualUi.smartMatchHelpLabel', 'Explain job matching score')}
              />
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 text-xs font-medium text-slate-700">
              {[
                { key: 'urgent', param: filters.urgentOnly, label: 'Urgent hiring jobs only' },
                {
                  key: 'skillsMatch',
                  param: filters.requireSkillsMatch,
                  label: 'Matches at least 1 of my skills',
                },
                {
                  key: 'locationCompat',
                  param: filters.requireLocationCompat,
                  label: 'Compatible with my location',
                },
                {
                  key: 'salaryCompat',
                  param: filters.requireSalaryCompat,
                  label: 'Currency-compatible salary',
                },
                {
                  key: 'typeCompat',
                  param: filters.requireTypeCompat,
                  label: 'Matches my employment types',
                },
                {
                  key: 'availCompat',
                  param: filters.requireAvailCompat,
                  label: 'Compatible with my availability',
                },
              ].map((chk) => (
                <label key={chk.key} className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={chk.param}
                    onChange={(e) =>
                      updateParams({ [chk.key]: e.target.checked ? 'true' : '' })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-[#0A66C2]"
                  />
                  <span>{chk.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-3">
            <Button variant="ghost" size="sm" onClick={clearAllFilters}>
              {t('jobs.resetAllFilters', 'Reset all filters')}
            </Button>
          </div>
        </Card>
      ) : null}

      {/* Results Header + Sort */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <span>
            <strong className="text-slate-900">{jobsState.totalCount}</strong>{' '}
            {jobsState.totalCount === 1
              ? t('jobs.opportunitiesFoundSingular', 'opportunity found')
              : t('jobs.opportunitiesFoundPlural', 'opportunities found')}
          </span>
          {(() => {
            const matchedCat = filters.categoryId
              ? catalogues.categories.find((c) => c.id === filters.categoryId)
              : filters.categoryName
              ? catalogues.categories.find(
                  (c) => c.name.toLowerCase() === filters.categoryName.toLowerCase()
                )
              : null;
            const activeCategoryDisplay = matchedCat
              ? localizeJobCategory(matchedCat, language).name
              : filters.categoryName;
            return activeCategoryDisplay ? (
              <Badge variant="primary">
                {t('jobs.categoryLabel', 'Category')}: {activeCategoryDisplay}
              </Badge>
            ) : null;
          })()}
          {filters.minMatch ? (
            <Badge variant="success">
              {t('jobs.minMatchLabel', 'Min')}: {filters.minMatch}%
            </Badge>
          ) : null}
          {filters.experience ? (
            <button
              type="button"
              onClick={() => updateParams({ exp: '' })}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200"
            >
              {filters.experience === 'fresher'
                ? t('marketplace.fresher', 'Fresher (0 yrs)')
                : `${t('marketplace.experienceFilterLabel', 'Experience')}: ${filters.experience}`}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          {filters.employmentType ? (
            <button
              type="button"
              onClick={() => updateParams({ employmentType: '' })}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200"
            >
              {formatEnumLabel(filters.employmentType, t)}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          {filters.workMode ? (
            <button
              type="button"
              onClick={() => updateParams({ workMode: '' })}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
            >
              {formatEnumLabel(filters.workMode, t)}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          {filters.discovery === 'flexible_inclusive' ? (
            <button
              type="button"
              onClick={() => updateParams({ discovery: '' })}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
            >
              {t('exploreJobs.subtitles.women', 'Flexible & return-to-work')}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          {filters.datePosted ? (
            <button
              type="button"
              onClick={() => updateParams({ datePosted: '' })}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {t('marketplace.datePostedLabel', 'Date posted')}: {filters.datePosted}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          {filters.qualification ? (
            <button
              type="button"
              onClick={() => updateParams({ qual: '' })}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {t('marketplace.qualificationFilterLabel', 'Qualification')}: {filters.qualification}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          {filters.shift ? (
            <button
              type="button"
              onClick={() => updateParams({ shift: '' })}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {t('marketplace.shiftFilterLabel', 'Work shift / schedule')}: {filters.shift}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          {filters.urgentOnly ? (
            <button
              type="button"
              onClick={() => updateParams({ urgent: '' })}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
            >
              {t('jobs.urgentOnlyLabel', 'Urgent only')}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          {filters.disclosedSalaryOnly ? (
            <button
              type="button"
              onClick={() => updateParams({ disclosedSalary: '' })}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
            >
              {t('jobs.disclosedSalaryOnly', 'Disclosed salary only')}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          {filters.remoteScope ? (
            <button
              type="button"
              onClick={() => updateParams({ remoteScope: '' })}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-800 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-200"
            >
              {t('jobs.remoteScopeLabel', 'Remote Eligibility')}: {filters.remoteScope}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          {filters.countryCode ? (
            <button
              type="button"
              onClick={() => updateParams({ country: '' })}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--ws-text-secondary)] hover:bg-[var(--ws-border)]"
            >
              {t('jobs.countryLabel', 'Country')}: {filters.countryCode}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          {filters.city ? (
            <button
              type="button"
              onClick={() => updateParams({ city: '' })}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--ws-text-secondary)] hover:bg-[var(--ws-border)]"
            >
              {t('jobs.cityLabel', 'City')}: {filters.city}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          {filters.q || filters.location || activeFilterCount > 0 ? (
            <button
              type="button"
              onClick={clearAllFilters}
              className="text-xs font-medium text-[#0A66C2] hover:underline cursor-pointer"
            >
              {t('buttons.resetFilters', 'Clear filters')}
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={showMapView ? 'primary' : 'outline'}
            size="sm"
            leftIcon={MapPin}
            onClick={() => setShowMapView((prev) => !prev)}
          >
            {showMapView
              ? t('worldMap.listViewBtn', 'List View')
              : t('location.showMapBtn', 'Map View')}
          </Button>
          <label htmlFor="jobs-sort" className="text-xs font-medium text-[var(--ws-text-muted)]">
            {t('jobs.sortByLabel', 'Sort by')}:
          </label>
          <select
            id="jobs-sort"
            value={filters.sortBy}
            onChange={(e) => updateParams({ sort: e.target.value })}
            className="rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ws-text)] focus:border-[var(--ws-accent)] focus:outline-none"
          >
            <option value="newest">{t('jobs.sortNewest', 'Newest')}</option>
            <option value="urgent_first">{t('jobs.sortUrgentFirst', 'Urgent Hiring First')}</option>
            {matchContext ? <option value="best_match">{t('jobs.sortBestMatch', 'Best Match')}</option> : null}
            {filters.q ? <option value="relevance">{t('jobs.sortRelevance', 'Relevance')}</option> : null}
            <option value="salary_high">{t('jobs.sortSalaryHigh', 'Salary: High to Low')}</option>
            <option value="salary_low">{t('jobs.sortSalaryLow', 'Salary: Low to High')}</option>
          </select>
        </div>
      </div>

      {filters.discovery === 'flexible_inclusive' ? (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3 text-xs text-teal-900 dark:border-teal-800/80 dark:bg-teal-950/40 dark:text-teal-100"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
          <p className="leading-relaxed">
            {t(
              'exploreJobs.womenHonestNote',
              'WORKSPHERE does not restrict jobs by gender or infer inclusivity from names or photos. Showing published remote, hybrid, part-time, freelance, contract, and explicitly labeled return-to-work or inclusive listings open to all qualified applicants.'
            )}
          </p>
        </div>
      ) : null}

      {showMapView ? (
        <Suspense
          fallback={
            <div className="flex h-[480px] items-center justify-center rounded-2xl border border-[var(--ws-border)] bg-[var(--ws-surface)] text-xs text-[var(--ws-text-muted)]">
              <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden="true" />
              {t('nearby.loadingMap', 'Loading interactive map...')}
            </div>
          }
        >
          <LazyWorldwideJobMap
            filters={filters}
            countriesCatalogue={catalogues.countries}
            savedJobIds={savedJobIds}
            onToggleSaveJob={handleToggleSave}
            onSelectLocationFilter={(updates) => updateParams(updates)}
          />
        </Suspense>
      ) : null}

      {actionError ? (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <p>{actionError}</p>
        </div>
      ) : null}

      {/* Job Feed */}
      {isJobsLoading ? (
        <div className="space-y-3" aria-busy="true" aria-label={t('jobs.searchingJobs', 'Searching published jobs...')}>
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="animate-pulse space-y-3 rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-5"
            >
              <div className="flex flex-wrap gap-2">
                <div className="h-5 w-20 rounded-full bg-[var(--ws-surface-subtle)]" />
                <div className="h-5 w-24 rounded-full bg-[var(--ws-surface-subtle)]" />
              </div>
              <div className="h-5 w-2/3 rounded bg-[var(--ws-surface-subtle)]" />
              <div className="h-3.5 w-1/2 rounded bg-[var(--ws-surface-subtle)]" />
              <div className="h-3.5 w-4/5 rounded bg-[var(--ws-surface-subtle)]" />
            </div>
          ))}
        </div>
      ) : jobsState.error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-4 text-sm text-[var(--ws-danger-text)]"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{jobsState.error}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={RotateCcw}
            onClick={() => setReloadTick((n) => n + 1)}
          >
            {t('buttons.retry', 'Retry')}
          </Button>
        </div>
      ) : displayedJobItems.length === 0 ? (
        <EmptyState
          icon={Briefcase}
          title={t('jobs.noJobsTitle', 'No matching jobs found')}
          description={t(
            'jobs.noJobsDesc',
            'No published jobs currently match your search or matching criteria. Try clearing or adjusting your filters.'
          )}
          action={
            filters.q || filters.location || activeFilterCount > 0 ? (
              <Button variant="outline" size="sm" onClick={clearAllFilters}>
                {t('buttons.clearAll', 'Clear all filters')}
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="space-y-4">
          {displayedJobItems.map(({ job, match }) => (
            <JobCard
              key={job.id}
              job={job}
              currencyMap={currencyMap}
              match={match}
              isSaved={savedSet.has(job.id)}
              isSavingToggle={Boolean(savingMap[job.id])}
              onToggleSave={handleToggleSave}
              isCompared={compareSet.has(job.id)}
              isComparisonToggle={Boolean(comparingMap[job.id])}
              onToggleCompare={handleToggleCompare}
            />
          ))}

          {!usesMatchEngineFilterOrSort && displayedJobItems.length < jobsState.totalCount ? (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={loadingMore ? Loader2 : ChevronRight}
                disabled={loadingMore}
                onClick={handleLoadMore}
              >
                {loadingMore
                  ? t('nearby.loadingMore', 'Loading more jobs...')
                  : t('nearby.loadMore', 'Load more jobs ({remaining} remaining)', {
                      remaining: Math.max(0, jobsState.totalCount - displayedJobItems.length),
                    })}
              </Button>
            </div>
          ) : null}

          {totalPages > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ws-border)] pt-4">
              <p className="text-xs text-[var(--ws-text-muted)]">
                {t('nearby.loadedOfTotal', 'Showing {loaded} loaded of {total} matching', {
                  loaded: displayedJobItems.length,
                  total: jobsState.totalCount,
                })}{' '}
                · Page <strong>{filters.page}</strong> / <strong>{totalPages}</strong>
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={ChevronLeft}
                  disabled={filters.page <= 1}
                  onClick={() => updateParams({ page: filters.page - 1 }, false)}
                >
                  {t('buttons.back', 'Previous')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  rightIcon={ChevronRight}
                  disabled={filters.page >= totalPages}
                  onClick={() => updateParams({ page: filters.page + 1 }, false)}
                >
                  {t('buttons.continue', 'Next')}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
