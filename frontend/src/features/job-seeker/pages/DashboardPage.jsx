import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  Circle,
  Clock,
  FileText,
  MapPin,
  MessageSquare,
  Search,
  Sparkles,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { ExploreJobsSection } from '../components/ExploreJobsSection';
import { ApplicationStatusBadge } from '../../applications/components/ApplicationStatusBadge';
import { AccordionSection } from '../../../shared/components/common/AccordionSection';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { LoadingState } from '../../../shared/components/common/LoadingState';
import { Modal } from '../../../shared/components/common/Modal';
import { PageHeader } from '../../../shared/components/common/PageHeader';
import { SearchBar } from '../../../shared/components/common/SearchBar';
import { RequestReviewPanel } from '../../verification/components/RequestReviewPanel';
import { useAuth } from '../../auth/hooks/useAuth';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  computeWorkerProfileCompletion,
  fetchWorkerDashboardData,
} from '../services/dashboardService';
import { fetchWorkerRecommendations } from '../../jobs/services/matchingService';
import { fetchMyModerationContext } from '../../verification/services/trustSafetyService';
import {
  formatDate,
  formatEnumLabel,
  formatJobLocation,
  formatSalaryRange,
} from '../../../shared/utils/formatters';

function getMatchBadgeVariant(score) {
  if (score >= 75) return 'success';
  if (score >= 50) return 'primary';
  return 'neutral';
}

const QUICK_FILTER_CHIPS = [
  { key: 'enums.REMOTE', fallback: 'Remote', to: '/jobs?workMode=REMOTE' },
  { key: 'enums.FULL_TIME', fallback: 'Full-time', to: '/jobs?employmentType=FULL_TIME' },
  { key: 'enums.PART_TIME', fallback: 'Part-time', to: '/jobs?employmentType=PART_TIME' },
  { key: 'enums.CONTRACT', fallback: 'Contract', to: '/jobs?employmentType=CONTRACT' },
  { key: 'dashboardExtra.quickUrgent', fallback: 'Urgent', to: '/jobs?urgent=true' },
];

/**
 * Job Seeker Dashboard (/dashboard):
 * Recommended jobs, recently posted jobs, saved jobs, application statuses,
 * and quick job search filters.
 */
export function DashboardPage() {
  const navigate = useNavigate();
  const { user, profile, workerProfile } = useAuth();
  const { t, language } = useLanguage();
  const userId = user?.id;

  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('recommended');
  const [showQuickFilters, setShowQuickFilters] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [summaryData, setSummaryData] = useState({
    skillCount: 0,
    interestCount: 0,
    applicationCount: 0,
    savedJobCount: 0,
    conversationCount: 0,
    recommendedJobs: [],
    recentJobs: [],
    applications: [],
    savedJobs: [],
  });
  const [recData, setRecData] = useState({
    recommendations: [],
    bestMatches: [],
    otherOpportunities: [],
    allScored: [],
    currencyMap: {},
  });
  const [moderationContext, setModerationContext] = useState({
    accountIssue: { hasRestriction: false, isActiveRestriction: false, reason: '', updatedAt: null },
    moderatedJobsById: {},
    appeals: [],
  });
  const [showReviewModal, setShowReviewModal] = useState(false);

  useEffect(() => {
    let active = true;
    if (!userId) return undefined;

    Promise.all([
      fetchWorkerDashboardData(userId),
      fetchWorkerRecommendations(userId, 12).catch(() => ({
        recommendations: [],
        bestMatches: [],
        otherOpportunities: [],
        allScored: [],
        context: { currencyMap: {} },
      })),
      fetchMyModerationContext(userId).catch(() => ({
        accountIssue: { hasRestriction: false, isActiveRestriction: false, reason: '', updatedAt: null },
        moderatedJobsById: {},
        appeals: [],
      })),
    ])
      .then(([summary, recResult, modCtx]) => {
        if (!active) return;
        setSummaryData(summary);
        setRecData({
          recommendations: recResult.recommendations || [],
          bestMatches: recResult.bestMatches || [],
          otherOpportunities: recResult.otherOpportunities || [],
          allScored: recResult.allScored || [],
          currencyMap: recResult.context?.currencyMap || {},
        });
        setModerationContext(modCtx);
        setLoadError('');
      })
      .catch((error) => {
        if (!active) return;
        setLoadError(error?.message || 'Unable to load dashboard data.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const completion = computeWorkerProfileCompletion({
    profile,
    workerProfile,
    skillCount: summaryData.skillCount,
    interestCount: summaryData.interestCount,
  });

  const handleQuickSearch = (value) => {
    const trimmed = value.trim();
    navigate(trimmed ? `/jobs?q=${encodeURIComponent(trimmed)}` : '/jobs');
  };

  if (isLoading) {
    return <LoadingState fullHeight label={t('dashboard.loadingDashboard', 'Loading your dashboard...')} />;
  }

  const displayName = profile?.full_name || user?.email || '';

  const sourceScored =
    recData.allScored?.length > 0
      ? recData.allScored
      : recData.recommendations?.length > 0
      ? recData.recommendations
      : (summaryData.recommendedJobs || [])
          .filter((job) => job.match)
          .map((job) => ({
            job,
            match: job.match,
            tier: job.recommendationTier || 'EXPLORE',
          }));

  const bestMatches = sourceScored
    .filter((entry) => (entry.tier || entry.match?.tier) === 'BEST')
    .slice(0, 5);
  const otherOpportunities = sourceScored
    .filter((entry) => (entry.tier || entry.match?.tier) === 'OTHER')
    .slice(0, 4);
  const combinedRecommended = [...bestMatches, ...otherOpportunities];

  return (
    <div className="space-y-5">
      <PageHeader
        title={
          displayName
            ? `${t('dashboard.workerWelcome', 'Welcome back')}, ${displayName}`
            : t('dashboard.workerWelcome', 'Dashboard')
        }
        description={t(
          'dashboardExtra.workerDesc',
          'Track applications, saved roles, and matched opportunities.'
        )}
        actions={
          <Link to="/jobs">
            <Button variant="primary" size="sm" leftIcon={Search}>
              {t('nav.findJobs', 'Find Jobs')}
            </Button>
          </Link>
        }
      />

      {loadError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-[var(--ws-danger-border)] bg-[var(--ws-danger-bg)] p-3.5 text-sm text-[var(--ws-danger-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{loadError}</p>
        </div>
      ) : null}

      {/* Contextual Account Review Notice (ONLY shown if account received a moderation decision) */}
      {moderationContext.accountIssue?.hasRestriction ||
      (moderationContext.appeals || []).some((a) => !a.job_id) ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] p-4 text-xs text-[var(--ws-warning-text)]">
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="font-semibold">
              {t('verif.accountModNotice', 'Account moderation notice')}
            </p>
            {moderationContext.accountIssue?.reason ? (
              <p className="opacity-90">{moderationContext.accountIssue.reason}</p>
            ) : null}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => setShowReviewModal(true)}>
            {t('verif.requestReviewTitle', 'Request a Review')}
          </Button>
          <Modal
            isOpen={showReviewModal}
            onClose={() => setShowReviewModal(false)}
            title={t('verif.requestReviewTitle', 'Request a Review')}
            maxWidth="max-w-lg"
          >
            <RequestReviewPanel
              jobId={null}
              decisionSummary={moderationContext.accountIssue?.reason || ''}
              appeals={moderationContext.appeals}
              onSubmitted={async () => {
                const modCtx = await fetchMyModerationContext(userId).catch(() => null);
                if (modCtx) setModerationContext(modCtx);
              }}
              onCancel={() => setShowReviewModal(false)}
            />
          </Modal>
        </div>
      ) : null}

      {/* Compact Search + Collapsible Quick Filters */}
      <Card padding="sm" className="space-y-2.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex-1">
            <SearchBar
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onClear={() => setSearchQuery('')}
              onSubmit={handleQuickSearch}
              enableVoiceSearch
              placeholder={t('dashboard.searchPlaceholder', 'Search jobs by title, skill, or location...')}
              buttonLabel={t('buttons.search', 'Search')}
              ariaLabel={t('buttons.search', 'Search opportunities')}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowQuickFilters((v) => !v)}
            aria-expanded={showQuickFilters}
          >
            {showQuickFilters ? 'Hide filters' : 'Quick filters'}
          </Button>
        </div>

        {showQuickFilters ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--ws-border-subtle)] pt-2.5">
            {QUICK_FILTER_CHIPS.map((chip) => (
              <Link
                key={chip.key}
                to={chip.to}
                className="rounded-full border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-3 py-1 text-xs font-medium text-[var(--ws-text-secondary)] hover:border-[var(--ws-border-strong)] hover:text-[var(--ws-text)]"
              >
                {t(chip.key, chip.fallback)}
              </Link>
            ))}
          </div>
        ) : null}
      </Card>

      {/* Visual Job Discovery Section (immediately accessible near top of dashboard) */}
      <ExploreJobsSection />

      {/* Lightweight 3-KPI Row */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Link
          to="/applications"
          className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] p-3.5 transition-colors hover:border-[var(--ws-border-strong)]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ws-text-muted)]">
              {t('nav.myApplications', 'My Applications')}
            </span>
            <FileText className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
          </div>
          <p className="mt-1.5 text-xl font-bold text-[var(--ws-text)]">{summaryData.applicationCount}</p>
        </Link>

        <Link
          to="/saved-jobs"
          className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] p-3.5 transition-colors hover:border-[var(--ws-border-strong)]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ws-text-muted)]">
              {t('nav.savedJobs', 'Saved Jobs')}
            </span>
            <Bookmark className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
          </div>
          <p className="mt-1.5 text-xl font-bold text-[var(--ws-text)]">{summaryData.savedJobCount}</p>
        </Link>

        <Link
          to="/messages"
          className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] p-3.5 transition-colors hover:border-[var(--ws-border-strong)]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--ws-text-muted)]">
              {t('nav.messages', 'Messages')}
            </span>
            <MessageSquare className="h-4 w-4 text-[var(--ws-accent-text)]" aria-hidden="true" />
          </div>
          <p className="mt-1.5 text-xl font-bold text-[var(--ws-text)]">{summaryData.conversationCount}</p>
        </Link>
      </div>

      {/* Tabbed Opportunity & Activity Feed (Progressive Disclosure) */}
      <Card>
        <div
          role="tablist"
          aria-label={t('attrUi.dashboardActivityViewsAria', 'Dashboard activity views')}
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ws-border-subtle)] pb-3"
        >
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: 'recommended', label: `${t('dashboard.recommendedJobs', 'Recommended')} (${combinedRecommended.length})` },
              { key: 'recent', label: `Recent (${summaryData.recentJobs?.length || 0})` },
              { key: 'applications', label: `Applications (${summaryData.applications?.length || 0})` },
              { key: 'saved', label: `Saved (${summaryData.savedJobs?.length || 0})` },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={
                  activeTab === tab.key
                    ? 'rounded-md bg-[var(--ws-accent)] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer'
                    : 'rounded-md border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--ws-text-secondary)] hover:text-[var(--ws-text)] cursor-pointer'
                }
              >
                {tab.label}
              </button>
            ))}
          </div>
          <Link
            to="/jobs"
            className="text-xs font-medium text-[var(--ws-accent-text)] hover:underline"
          >
            Browse all →
          </Link>
        </div>

        <div className="mt-4">
          {activeTab === 'recommended' ? (
            <div className="space-y-5">
              {bestMatches.length === 0 ? (
                <div className="rounded-lg border border-[var(--ws-border-subtle)] bg-[var(--ws-surface-subtle)] p-5 text-center">
                  <Sparkles className="mx-auto h-6 w-6 text-[var(--ws-text-muted)]" aria-hidden="true" />
                  <p className="mt-2 text-sm font-medium text-[var(--ws-text)]">
                    We couldn&apos;t find strong matches right now. Add more skills or update your preferences to improve your recommendations.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                    <Link to="/profile">
                      <Button variant="primary" size="sm">Update Profile</Button>
                    </Link>
                    <Link to="/jobs">
                      <Button variant="outline" size="sm">Explore All Jobs</Button>
                    </Link>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--ws-text-muted)]">
                      Best Matches ({bestMatches.length})
                    </h4>
                  </div>
                  <ul className="divide-y divide-[var(--ws-border-subtle)]">
                    {bestMatches.map(({ job, match }) => {
                      const score = match?.totalScore ?? 0;
                      const salaryText = formatSalaryRange({
                        salaryMin: job.salary_min,
                        salaryMax: job.salary_max,
                        currencyCode: job.currency_code,
                        currencySymbol: recData.currencyMap[job.currency_code]?.symbol || '',
                        paymentFrequency: job.payment_frequency,
                      });
                      return (
                        <li
                          key={job.id}
                          className="flex flex-col justify-between gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant={getMatchBadgeVariant(score)}>{score}% Match</Badge>
                              {job.is_prototype ? (
                                <Badge variant="neutral">Demo Listing</Badge>
                              ) : null}
                              {job.employment_type ? (
                                <Badge variant="neutral">{formatEnumLabel(job.employment_type, t)}</Badge>
                              ) : null}
                              {job.work_mode ? (
                                <Badge variant="neutral">{formatEnumLabel(job.work_mode, t)}</Badge>
                              ) : null}
                            </div>
                            <h3 className="mt-1.5 text-sm font-semibold text-[var(--ws-text)]">
                              <Link to={`/jobs/${job.id}`} className="hover:text-[var(--ws-accent-text)] hover:underline">
                                {job.title}
                              </Link>
                            </h3>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ws-text-muted)]">
                              {job.recruiter_name ? <span className="font-medium text-[var(--ws-text-secondary)]">{job.recruiter_name}</span> : null}
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                                {formatJobLocation(
                                  {
                                    locality: job.locality,
                                    city: job.city,
                                    stateRegion: job.state_region,
                                    countryCode: job.country_code,
                                  },
                                  language
                                )}
                              </span>
                              {salaryText ? <span className="font-medium text-[var(--ws-text)]">{salaryText}</span> : null}
                            </div>
                            {match?.reasons?.length > 0 ? (
                              <p className="mt-1 text-xs text-[var(--ws-text-secondary)]">
                                {match.reasons.slice(0, 2).join(' ')}
                              </p>
                            ) : null}
                          </div>
                          <Link to={`/jobs/${job.id}`} className="shrink-0">
                            <Button variant="primary" size="sm">View</Button>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {otherOpportunities.length > 0 ? (
                <div className="border-t border-[var(--ws-border-subtle)] pt-4">
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--ws-text-muted)]">
                    Other Opportunities ({otherOpportunities.length})
                  </h4>
                  <ul className="divide-y divide-[var(--ws-border-subtle)]">
                    {otherOpportunities.map(({ job, match }) => {
                      const score = match?.totalScore ?? 0;
                      const salaryText = formatSalaryRange({
                        salaryMin: job.salary_min,
                        salaryMax: job.salary_max,
                        currencyCode: job.currency_code,
                        currencySymbol: recData.currencyMap[job.currency_code]?.symbol || '',
                        paymentFrequency: job.payment_frequency,
                      });
                      return (
                        <li
                          key={job.id}
                          className="flex flex-col justify-between gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant={getMatchBadgeVariant(score)}>{score}%</Badge>
                              {job.is_prototype ? (
                                <Badge variant="neutral">Demo Listing</Badge>
                              ) : null}
                              {job.employment_type ? (
                                <Badge variant="neutral">{formatEnumLabel(job.employment_type, t)}</Badge>
                              ) : null}
                              {job.work_mode ? (
                                <Badge variant="neutral">{formatEnumLabel(job.work_mode, t)}</Badge>
                              ) : null}
                            </div>
                            <h3 className="mt-1.5 text-sm font-semibold text-[var(--ws-text)]">
                              <Link to={`/jobs/${job.id}`} className="hover:text-[var(--ws-accent-text)] hover:underline">
                                {job.title}
                              </Link>
                            </h3>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ws-text-muted)]">
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                                {formatJobLocation(
                                  {
                                    locality: job.locality,
                                    city: job.city,
                                    stateRegion: job.state_region,
                                    countryCode: job.country_code,
                                  },
                                  language
                                )}
                              </span>
                              {salaryText ? <span className="font-medium text-[var(--ws-text)]">{salaryText}</span> : null}
                            </div>
                            {match?.reasons?.length > 0 ? (
                              <p className="mt-1 text-xs text-[var(--ws-text-secondary)]">
                                {match.reasons.slice(0, 2).join(' ')}
                              </p>
                            ) : null}
                          </div>
                          <Link to={`/jobs/${job.id}`} className="shrink-0">
                            <Button variant="outline" size="sm">View</Button>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              <div className="flex items-center justify-between border-t border-[var(--ws-border-subtle)] pt-3">
                <p className="text-xs text-[var(--ws-text-muted)]">
                  Want to see every active listing across all categories?
                </p>
                <Link to="/jobs">
                  <Button variant="outline" size="sm">Explore All Jobs</Button>
                </Link>
              </div>
            </div>
          ) : null}

          {activeTab === 'recent' ? (
            !summaryData.recentJobs?.length ? (
              <p className="text-sm text-[var(--ws-text-muted)]">No recently posted jobs available.</p>
            ) : (
              <ul className="divide-y divide-[var(--ws-border-subtle)]">
                {summaryData.recentJobs.slice(0, 6).map((job) => (
                  <li key={job.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <Link
                        to={`/jobs/${job.id}`}
                        className="truncate text-sm font-semibold text-[var(--ws-text)] hover:text-[var(--ws-accent-text)] hover:underline"
                      >
                        {job.title}
                      </Link>
                      <p className="mt-0.5 flex items-center gap-2 text-xs text-[var(--ws-text-muted)]">
                        <Clock className="h-3 w-3 shrink-0" />
                        {job.city || job.country_code || 'Flexible location'} ·{' '}
                        {formatDate(job.published_at || job.created_at, language)}
                      </p>
                    </div>
                    <Badge variant="neutral">{formatEnumLabel(job.work_mode || job.employment_type, t)}</Badge>
                  </li>
                ))}
              </ul>
            )
          ) : null}

          {activeTab === 'applications' ? (
            !summaryData.applications?.length ? (
              <p className="text-xs text-[var(--ws-text-muted)]">
                No submitted applications yet. Open any job to apply.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--ws-border-subtle)]">
                {summaryData.applications.map((app) => (
                  <li key={app.id} className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--ws-text)]">
                        {app.jobs?.title || 'Job Application'}
                      </p>
                      <p className="text-xs text-[var(--ws-text-muted)]">
                        {formatDate(app.applied_at, language)}
                      </p>
                    </div>
                    <ApplicationStatusBadge status={app.status} />
                  </li>
                ))}
              </ul>
            )
          ) : null}

          {activeTab === 'saved' ? (
            !summaryData.savedJobs?.length ? (
              <p className="text-xs text-[var(--ws-text-muted)]">
                Bookmark roles in Find Jobs to compare and review later.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--ws-border-subtle)]">
                {summaryData.savedJobs.map((job) => (
                  <li key={job.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <Link
                        to={`/jobs/${job.id}`}
                        className="truncate text-sm font-semibold text-[var(--ws-text)] hover:text-[var(--ws-accent-text)] hover:underline"
                      >
                        {job.title}
                      </Link>
                      <p className="truncate text-xs text-[var(--ws-text-muted)]">
                        {job.recruiter_name || job.city || 'Open role'}
                      </p>
                    </div>
                    <Link to={`/jobs/${job.id}`}>
                      <Button variant="outline" size="sm">View</Button>
                    </Link>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </div>
      </Card>

      {/* Expandable Profile Completion Checklist (collapsed by default) */}
      <AccordionSection
        id="dashboard-profile-completion"
        title={t('attrUi.profileCompletionTitle', 'Profile Completion')}
        subtitle={`${completion.completedCount} of ${completion.totalChecks} items completed`}
        badge={
          <Badge variant={completion.percentage === 100 ? 'success' : 'primary'}>
            {completion.percentage}%
          </Badge>
        }
        defaultOpen={false}
      >
        <div className="space-y-4">
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--ws-surface-subtle)]">
            <div
              className="h-full bg-[var(--ws-accent)] transition-all"
              style={{ width: `${completion.percentage}%` }}
            />
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {completion.checks.map((item) => (
              <li key={item.label} className="flex items-center gap-2 text-xs">
                {item.done ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--ws-success-text)]" aria-hidden="true" />
                ) : (
                  <Circle className="h-4 w-4 shrink-0 text-[var(--ws-text-subtle)]" aria-hidden="true" />
                )}
                <span className={item.done ? 'text-[var(--ws-text-muted)]' : 'font-medium text-[var(--ws-text)]'}>
                  {item.label}
                </span>
              </li>
            ))}
          </ul>
          <div>
            <Link to="/profile">
              <Button variant="outline" size="sm">
                Edit My Profile
              </Button>
            </Link>
          </div>
        </div>
      </AccordionSection>
    </div>
  );
}
