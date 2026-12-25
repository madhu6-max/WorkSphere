import { useMemo, useState } from 'react';
import {
  Bookmark,
  CalendarClock,
  CheckCircle2,
  Circle,
  FileText,
  Handshake,
  Info,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { WORKER_ANALYTICS_SECTIONS } from '../utils/analyticsUtils';
import { cn } from '../../../shared/utils/cn';
import {
  formatDate,
  formatEnumLabel,
  formatSalaryRange,
} from '../../../shared/utils/formatters';
import { localizeSkill } from '../../../shared/utils/referenceLocalization';
import { StatCard } from '../../../shared/components/cards/StatCard';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card, CardHeader } from '../../../shared/components/common/Card';
import {
  DonutBreakdownChart,
  HorizontalBarBreakdown,
  TimeSeriesBarChart,
} from '../../../shared/components/analytics/AnalyticsCharts';

const APP_STATUS_COLORS = {
  APPLIED: '#0A66C2',
  SHORTLISTED: '#1D4ED8',
  INTERVIEW: '#0284C7',
  ACCEPTED: '#059669',
  JOINED: '#047857',
  COMPLETED: '#0F2942',
  REJECTED: '#DC2626',
  WITHDRAWN: '#94A3B8',
};

/**
 * Single-view Worker Analytics workspace backed by live Supabase + prototype records.
 */
export function WorkerAnalyticsPanel({
  data,
  dateRangeLabel,
  filterBar = null,
  initialSection = 'overview',
}) {
  const { t, language } = useLanguage();
  const [activeSection, setActiveSection] = useState(
    WORKER_ANALYTICS_SECTIONS.some((s) => s.key === initialSection)
      ? initialSection
      : 'overview'
  );
  const [showFilters, setShowFilters] = useState(false);
  const [appStatusFilter, setAppStatusFilter] = useState('ALL');

  const {
    totals = {},
    applicationsByStatus = {},
    interviewsByStatus = {},
    interviewsByMode = {},
    employmentsByStatus = {},
    offerSalaryByCurrency = [],
    completion = { percentage: 0, checks: [] },
    matchInsights = {},
    activitySeries = [],
    recentApplications = [],
    recentInterviews = [],
    recentOffers = [],
    recentSavedJobs = [],
  } = data || {};

  const filteredApplications = useMemo(() => {
    if (appStatusFilter === 'ALL') return recentApplications;
    return recentApplications.filter((a) => a.status === appStatusFilter);
  }, [recentApplications, appStatusFilter]);

  if (!data) return null;

  const appSegments = Object.entries(applicationsByStatus || {}).map(([status, count]) => ({
    label: formatEnumLabel(status, t),
    count,
    color: APP_STATUS_COLORS[status] || '#64748B',
  }));

  const interviewModeItems = Object.entries(interviewsByMode || {}).map(([mode, count]) => ({
    label: formatEnumLabel(mode, t),
    count,
  }));

  const employmentItems = Object.entries(employmentsByStatus || {}).map(([status, count]) => ({
    label: formatEnumLabel(status, t),
    count,
    colorClass: 'bg-emerald-600',
  }));

  const factorRows = [
    { label: 'Skills (35%)', factor: matchInsights.factorAverages?.skills },
    { label: 'Interests & Category (25%)', factor: matchInsights.factorAverages?.interests },
    { label: 'Location & Remote (15%)', factor: matchInsights.factorAverages?.location },
    { label: 'Employment Type (10%)', factor: matchInsights.factorAverages?.employmentType },
    { label: 'Availability & Schedule (10%)', factor: matchInsights.factorAverages?.availability },
    { label: 'Salary Compatibility (5%)', factor: matchInsights.factorAverages?.pay },
  ];

  const matchedTopJobs = matchInsights.topJobs || [];

  return (
    <div className="min-w-0 space-y-5">
      {/* Section Selector + Contextual Period Filter Toggle */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label={t('residualUi.workerAnalyticsSectionsAria', 'Worker analytics sections')}
          className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1"
        >
          {WORKER_ANALYTICS_SECTIONS.map((section) => {
            const isSelected = activeSection === section.key;
            return (
              <button
                key={section.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveSection(section.key)}
                className={cn(
                  'shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                  isSelected
                    ? 'bg-[var(--ws-accent)] text-white'
                    : 'border border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-text-secondary)] hover:bg-[var(--ws-surface-subtle)]'
                )}
              >
                {t(`analyticsExtra.sections.${section.key}`, section.label)}
              </button>
            );
          })}
        </div>

        {filterBar ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={SlidersHorizontal}
            onClick={() => setShowFilters((v) => !v)}
          >
            {dateRangeLabel || 'Period'}
          </Button>
        ) : null}
      </div>

      {showFilters && filterBar ? <div>{filterBar}</div> : null}

      {/* SECTION: OVERVIEW */}
      {activeSection === 'overview' ? (
        <div className="space-y-5" role="tabpanel" aria-label={t('residualUi.overviewTabAria', 'Overview')}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label={t('analyticsUi.appsSubmitted', 'Applications Submitted')}
              value={totals.applicationsInRange ?? 0}
              helper={`${totals.applicationsAllTime ?? 0} total (${dateRangeLabel})`}
              icon={FileText}
            />
            <StatCard
              label={t('analyticsUi.interviewsReceived', 'Interviews Received')}
              value={totals.interviewsInRange ?? 0}
              helper={`${interviewsByStatus.COMPLETED || 0} completed · ${interviewsByStatus.SCHEDULED || 0} scheduled`}
              icon={CalendarClock}
            />
            <StatCard
              label={t('analyticsUi.hiringOffers', 'Hiring Offers')}
              value={totals.offersInRange ?? 0}
              helper={`${employmentsByStatus.JOINED || 0} joined · ${employmentsByStatus.COMPLETED || 0} completed`}
              icon={Handshake}
            />
            <StatCard
              label={t('analyticsUi.jobsSaved', 'Jobs Saved')}
              value={totals.savedJobsAllTime ?? 0}
              helper={`${totals.savedJobsInRange ?? 0} saved · ${completion.percentage}% profile`}
              icon={Bookmark}
            />
          </div>

          <Card>
            <CardHeader
              title={t('analyticsUi.workerCompletion', 'Worker Profile Completion')}
              subtitle={t('analyticsUi.workerCompletionSub', 'Calculated from your saved profile fields (resumes remain optional).')}
              badge={<Badge variant="primary">{completion.percentage}%</Badge>}
            />
            <div className="mt-3 space-y-3">
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-[var(--ws-surface-subtle)]"
                role="progressbar"
                aria-valuenow={completion.percentage}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={t('residualUi.workerProfileCompletionAria', 'Worker profile completion')}
              >
                <div
                  className="h-full bg-[var(--ws-accent)]"
                  style={{ width: `${completion.percentage}%` }}
                />
              </div>
              <ul className="grid gap-2 text-xs sm:grid-cols-2">
                {completion.checks.map((check) => (
                  <li key={check.label} className="flex items-center gap-2">
                    {check.done ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-[var(--ws-text-muted)]" aria-hidden="true" />
                    )}
                    <span className={check.done ? 'text-[var(--ws-text)]' : 'text-[var(--ws-text-muted)]'}>
                      {check.label}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="pt-1">
                <Link
                  to="/profile"
                  className="text-xs font-semibold text-[var(--ws-accent-text)] hover:underline"
                >
                  Update Worker Profile →
                </Link>
              </div>
            </div>
          </Card>

          <div className="flex items-start gap-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-4 py-3 text-xs text-[var(--ws-text-muted)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ws-accent-text)]" aria-hidden="true" />
            <p>
              <strong className="text-[var(--ws-text)]">{t('analyticsUi.dataScopeLabel', 'Data Scope:')}</strong> Metrics reflect your authenticated worker records across applications, interviews, offers, saved jobs, and live open jobs.
            </p>
          </div>
        </div>
      ) : null}

      {/* SECTION: APPLICATIONS */}
      {activeSection === 'applications' ? (
        <div className="space-y-5" role="tabpanel" aria-label={t('residualUi.applicationsTabAria', 'Applications')}>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] p-3">
            <p className="text-xs font-medium text-[var(--ws-text-secondary)]">
              Showing {filteredApplications.length} recent applications ({dateRangeLabel})
            </p>
            <div className="flex items-center gap-2">
              <label htmlFor="worker-app-status-filter" className="text-xs text-[var(--ws-text-muted)]">
                Status:
              </label>
              <select
                id="worker-app-status-filter"
                value={appStatusFilter}
                onChange={(e) => setAppStatusFilter(e.target.value)}
                className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-2.5 py-1 text-xs text-[var(--ws-text)] focus:border-[var(--ws-accent)] focus:outline-none"
              >
                <option value="ALL">{t('analyticsUi.allStatuses', 'All Statuses')}</option>
                {Object.keys(applicationsByStatus).map((status) => (
                  <option key={status} value={status}>
                    {formatEnumLabel(status, t)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <TimeSeriesBarChart
                title={t('analyticsUi.appActivityTime', 'Application Activity Over Time')}
                subtitle={`Applications, interviews, and offers (${dateRangeLabel}).`}
                buckets={activitySeries}
                series={[
                  { key: 'applications', label: 'Applications', color: '#0A66C2' },
                  { key: 'interviews', label: 'Interviews', color: '#64748B' },
                  { key: 'offers', label: 'Offers', color: '#059669' },
                ]}
              />
            </div>
            <div className="lg:col-span-5">
              <DonutBreakdownChart
                title={t('analyticsUi.appStatusBreakdown', 'Application Status Breakdown')}
                subtitle={`Across ${totals.applicationsInRange ?? 0} applications in this period.`}
                segments={appSegments}
                centerLabel={t('residualUi.applicationsCenter', 'Applications')}
              />
            </div>
          </div>

          <Card>
            <CardHeader
              title={t('analyticsUi.recentApps', 'Recent Applications')}
              subtitle={t('analyticsUi.recentAppsSub', 'Open an application to inspect timeline and updates.')}
              action={
                <Link to="/applications" className="text-xs font-semibold text-[var(--ws-accent-text)] hover:underline">
                  Manage Applications →
                </Link>
              }
            />
            {filteredApplications.length === 0 ? (
              <p className="mt-4 rounded-lg border border-dashed border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-4 py-6 text-center text-xs text-[var(--ws-text-muted)]">
                No applications match the selected period and status.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--ws-border-subtle)] text-xs">
                {filteredApplications.map((app) => (
                  <li key={app.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <Link
                        to={app.job_id ? `/jobs/${app.job_id}` : '/applications'}
                        className="truncate font-semibold text-[var(--ws-text)] hover:text-[var(--ws-accent-text)] hover:underline"
                      >
                        {app.jobTitle}
                      </Link>
                      <p className="mt-0.5 text-[var(--ws-text-muted)]">
                        Applied {formatDate(app.applied_at, language)}
                      </p>
                    </div>
                    <Badge variant="neutral">{formatEnumLabel(app.status, t)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}

      {/* SECTION: INTERVIEWS */}
      {activeSection === 'interviews' ? (
        <div className="space-y-5" role="tabpanel" aria-label={t('residualUi.interviewsTabAria', 'Interviews')}>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label={t('analyticsUi.interviewsInPeriod', 'Interviews in Period')} value={totals.interviewsInRange ?? 0} helper={dateRangeLabel} />
            <StatCard label={t('analyticsUi.scheduled', 'Scheduled')} value={interviewsByStatus.SCHEDULED || 0} helper="Upcoming sessions" />
            <StatCard label={t('analyticsUi.completed', 'Completed')} value={interviewsByStatus.COMPLETED || 0} helper="Finished interviews" />
          </div>

          <HorizontalBarBreakdown
            title={t('analyticsUi.interviewsByFormat', 'Interviews by Format')}
            subtitle={t('residualUi.interviewsFormatSub', 'Online, phone, and in-person interview distribution.')}
            items={interviewModeItems}
            emptyText={t('residualUi.noInterviewsInRange', 'No interviews recorded in this date range.')}
          />

          <Card>
            <CardHeader title={t('analyticsUi.interviewRecords', 'Interview Records')} subtitle={`Recent interviews in ${dateRangeLabel}.`} />
            {recentInterviews.length === 0 ? (
              <p className="mt-4 rounded-lg border border-dashed border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-4 py-6 text-center text-xs text-[var(--ws-text-muted)]">
                No interviews scheduled in this period.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--ws-border-subtle)] text-xs">
                {recentInterviews.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div>
                      <p className="font-semibold text-[var(--ws-text)]">
                        {formatEnumLabel(item.interview_mode || 'INTERVIEW', t)} Interview
                      </p>
                      <p className="text-[var(--ws-text-muted)]">
                        {item.scheduled_at ? formatDate(item.scheduled_at, language) : 'Pending schedule'}
                      </p>
                    </div>
                    <Badge variant="primary">{formatEnumLabel(item.status || 'SCHEDULED', t)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}

      {/* SECTION: OFFERS */}
      {activeSection === 'offers' ? (
        <div className="space-y-5" role="tabpanel" aria-label={t('residualUi.offersTabAria', 'Offers')}>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label={t('analyticsUi.hiringOffers', 'Hiring Offers')} value={totals.offersInRange ?? 0} helper={dateRangeLabel} />
            <StatCard label={t('analyticsUi.joined', 'Joined')} value={employmentsByStatus.JOINED || 0} helper="Active engagements" />
            <StatCard label={t('analyticsUi.completed', 'Completed')} value={employmentsByStatus.COMPLETED || 0} helper="Finished contracts" />
          </div>

          <HorizontalBarBreakdown
            title={t('residualUi.empOfferStatusTitle', 'Employment Offer Status')}
            subtitle={t('residualUi.empOfferStatusSub', 'Employment confirmations and completion progress in period.')}
            items={employmentItems}
            emptyText={t('residualUi.noOffersInPeriod', 'No hiring offers or employment records in this period.')}
          />

          {offerSalaryByCurrency.length > 0 ? (
            <Card>
              <CardHeader
                title={t('residualUi.agreedCompTitle', 'Agreed Offer Compensation Summary')}
                subtitle={t('residualUi.agreedCompSub', 'Grouped strictly by currency code (no mixed-currency aggregation).')}
              />
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {offerSalaryByCurrency.map((group) => (
                  <div
                    key={group.currencyCode}
                    className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3 text-xs"
                  >
                    <p className="font-semibold text-[var(--ws-text)]">
                      {group.currencyCode} ({group.count} {group.count === 1 ? 'record' : 'records'})
                    </p>
                    <p className="mt-1 text-[var(--ws-text-secondary)]">
                      Average agreed:{' '}
                      <strong>
                        {formatSalaryRange({
                          salaryMin: group.average,
                          salaryMax: group.average,
                          currencyCode: group.currencyCode,
                        })}
                      </strong>
                    </p>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {recentOffers.length > 0 ? (
            <Card>
              <CardHeader title={t('residualUi.recentOffersTitle', 'Recent Offer Records')} subtitle={t('residualUi.recentOffersSub', 'Your confirmed or pending offers.')} />
              <ul className="mt-4 divide-y divide-[var(--ws-border-subtle)] text-xs">
                {recentOffers.map((offer) => (
                  <li key={offer.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div>
                      <p className="font-semibold text-[var(--ws-text)]">
                        {offer.agreed_salary
                          ? formatSalaryRange({
                              salaryMin: offer.agreed_salary,
                              salaryMax: offer.agreed_salary,
                              currencyCode: offer.currency_code || 'USD',
                              paymentFrequency: offer.payment_frequency,
                            })
                          : 'Employment Record'}
                      </p>
                      <p className="text-[var(--ws-text-muted)]">
                        Recorded {formatDate(offer.created_at, language)}
                      </p>
                    </div>
                    <Badge variant="success">{formatEnumLabel(offer.employment_status, t)}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* SECTION: SAVED JOBS */}
      {activeSection === 'saved' ? (
        <div className="space-y-5" role="tabpanel" aria-label={t('residualUi.savedJobsTabAria', 'Saved Jobs')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <StatCard
              label={t('analyticsUi.totalSavedJobs', 'Total Saved Jobs')}
              value={totals.savedJobsAllTime ?? 0}
              helper="Across your entire saved collection"
              icon={Bookmark}
            />
            <StatCard
              label={t('analyticsUi.savedInPeriod', 'Saved in Period')}
              value={totals.savedJobsInRange ?? 0}
              helper={dateRangeLabel}
            />
          </div>

          <Card>
            <CardHeader
              title={t('residualUi.savedJobsOverviewTitle', 'Saved Jobs Overview')}
              subtitle={t('residualUi.savedJobsOverviewSub', 'Review and compare jobs you bookmarked.')}
              action={
                <Link to="/saved-jobs" className="text-xs font-semibold text-[var(--ws-accent-text)] hover:underline">
                  Open Saved Jobs →
                </Link>
              }
            />
            {recentSavedJobs.length === 0 ? (
              <p className="mt-4 rounded-lg border border-dashed border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-4 py-6 text-center text-xs text-[var(--ws-text-muted)]">
                No jobs saved in this date range.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--ws-border-subtle)] text-xs">
                {recentSavedJobs.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div>
                      <p className="font-medium text-[var(--ws-text)]">Job ID: {row.job_id}</p>
                      <p className="text-[var(--ws-text-muted)]">
                        Saved {formatDate(row.saved_at, language)}
                      </p>
                    </div>
                    <Link to={`/jobs/${row.job_id}`}>
                      <Button variant="outline" size="sm">{t('buttons.viewJob', 'View Job')}</Button>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}

      {/* SECTION: JOB MATCHES */}
      {activeSection === 'matches' ? (
        <div className="space-y-5" role="tabpanel" aria-label={t('residualUi.jobMatchesTabAria', 'Job Matches')}>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label={t('analyticsUi.averageMatch', 'Average Match')}
              value={matchInsights.avgMatchScore !== null && matchInsights.avgMatchScore !== undefined ? `${matchInsights.avgMatchScore}%` : 'N/A'}
              helper={`Across ${matchInsights.totalEvaluatedJobs || 0} open jobs`}
              icon={Sparkles}
            />
            <StatCard
              label={t('analyticsUi.strongMatches', 'Strong Matches')}
              value={matchInsights.strongMatchesCount || 0}
              helper="Jobs scoring 70%+"
            />
            <StatCard
              label={t('analyticsUi.profileSignals', 'Profile Signals')}
              value={`${totals.skillsCount ?? 0} / ${totals.interestsCount ?? 0}`}
              helper="Saved skills / interests"
            />
          </div>

          <Card className="space-y-4">
            <CardHeader
              title={t('residualUi.compatBreakdownTitle', 'Compatibility Factor Breakdown (0–100)')}
              subtitle={t('residualUi.compatBreakdownSub', 'Calculated using Skills (35%), Interests & Category (25%), Location (15%), Employment Type (10%), Availability (10%), and Salary (5%).')}
              action={
                <Link to="/jobs?sort=best_match" className="text-xs font-semibold text-[var(--ws-accent-text)] hover:underline">
                  Explore All Jobs →
                </Link>
              }
            />

            {matchInsights.factorAverages ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {factorRows.map((item) => {
                  const isObj = item.factor && typeof item.factor === 'object';
                  const hasData = isObj
                    ? item.factor.hasData
                    : item.factor !== null && item.factor !== undefined;
                  const isNeutralOnly = isObj ? Boolean(item.factor.isNeutralOnly) : false;
                  const scoreVal = isObj ? item.factor.score : item.factor;
                  const barWidth = hasData ? Math.max(0, Math.min(100, Number(scoreVal || 0))) : 0;

                  return (
                    <div key={item.label} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[var(--ws-text-secondary)]">{item.label}</span>
                        {hasData ? (
                          <span className="font-semibold text-[var(--ws-text)]">{scoreVal}%</span>
                        ) : (
                          <span className="text-[11px] font-medium text-[var(--ws-text-muted)]">
                            {isNeutralOnly ? 'Neutral (50%)' : 'No data yet'}
                          </span>
                        )}
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ws-surface-subtle)]">
                        <div
                          className="h-full rounded-full bg-[var(--ws-accent)]"
                          style={{
                            width: `${hasData ? barWidth : isNeutralOnly ? 50 : 0}%`,
                            opacity: hasData ? 1 : 0.35,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[var(--ws-text-muted)]">
                We couldn&apos;t find strong matches right now. Add more skills or update your preferences to improve your recommendations.
              </p>
            )}

            <div className="grid gap-4 border-t border-[var(--ws-border-subtle)] pt-3 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs font-semibold text-[var(--ws-text)]">
                  Your In-Demand Skills Matched
                </p>
                {!(matchInsights.topMatchedSkills || []).length ? (
                  <p className="text-xs text-[var(--ws-text-muted)]">{t('analyticsUi.noSkillOverlap', 'No overlapping job skills detected yet.')}</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {matchInsights.topMatchedSkills.map((s) => (
                      <Badge key={s.name} variant="success">
                        {localizeSkill(s, language).name} ({s.count})
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <p className="mb-1.5 text-xs font-semibold text-[var(--ws-text)]">
                  Frequently Requested Missing Skills
                </p>
                {!(matchInsights.topMissingSkills || []).length ? (
                  <p className="text-xs text-[var(--ws-text-muted)]">{t('analyticsUi.noCommonGaps', 'No common skill gaps found in evaluated jobs.')}</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {matchInsights.topMissingSkills.map((s) => (
                      <Badge key={s.name} variant="warning">
                        {localizeSkill(s, language).name} ({s.count})
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title={t('residualUi.topOpportunitiesTitle', 'Top Evaluated Opportunities')}
              subtitle={t('residualUi.topOpportunitiesSub', 'Ranked strictly by skill, interest, location, type, availability, and salary fit.')}
              action={
                <Link to="/profile" className="text-xs font-semibold text-[var(--ws-accent-text)] hover:underline">
                  Update Profile →
                </Link>
              }
            />
            {matchedTopJobs.length === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-5 text-center text-xs text-[var(--ws-text-muted)]">
                We couldn&apos;t find strong matches right now. Add more skills or update your preferences to improve your recommendations.
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--ws-border-subtle)] text-xs">
                {matchedTopJobs.map((job) => (
                  <li key={job.id} className="flex flex-col justify-between gap-2 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={job.score >= 70 ? 'success' : job.score >= 45 ? 'primary' : 'neutral'}>
                          {job.score}% Match
                        </Badge>
                        {job.is_prototype ? <Badge variant="neutral">{t('analyticsUi.demoListing', 'Demo Listing')}</Badge> : null}
                      </div>
                      <Link
                        to={`/jobs/${job.id}`}
                        className="mt-1 block truncate text-sm font-semibold text-[var(--ws-text)] hover:text-[var(--ws-accent-text)] hover:underline"
                      >
                        {job.title}
                      </Link>
                      {job.reasons?.length > 0 ? (
                        <p className="mt-0.5 text-[var(--ws-text-muted)]">
                          {job.reasons.slice(0, 2).join(' ')}
                        </p>
                      ) : null}
                    </div>
                    <Link to={`/jobs/${job.id}`} className="shrink-0">
                      <Button variant="outline" size="sm">{t('buttons.viewJob', 'View Job')}</Button>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}
    </div>
  );
}
