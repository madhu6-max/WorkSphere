import { useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Info,
  SlidersHorizontal,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { RECRUITER_ANALYTICS_SECTIONS } from '../../job-seeker/utils/analyticsUtils';
import { cn } from '../../../shared/utils/cn';
import { formatDate, formatEnumLabel, formatSalaryRange } from '../../../shared/utils/formatters';
import { StatCard } from '../../../shared/components/cards/StatCard';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card, CardHeader } from '../../../shared/components/common/Card';
import {
  DonutBreakdownChart,
  HorizontalBarBreakdown,
  TimeSeriesBarChart,
} from '../../../shared/components/analytics/AnalyticsCharts';

const JOB_STATUS_COLORS = {
  PUBLISHED: '#059669',
  DRAFT: '#64748B',
  PAUSED: '#D97706',
  FILLED: '#0A66C2',
  CLOSED: '#475569',
  EXPIRED: '#DC2626',
};

/**
 * Single-view Recruiter Analytics & Insights workspace backed by recruiter-owned
 * jobs, applications, interviews, and employment_records.
 */
export function RecruiterAnalyticsPanel({
  data,
  dateRangeLabel,
  filterBar = null,
  initialSection = 'overview',
}) {
  const { t, language } = useLanguage();
  const [activeSection, setActiveSection] = useState(
    RECRUITER_ANALYTICS_SECTIONS.some((s) => s.key === initialSection)
      ? initialSection
      : 'overview'
  );
  const [showFilters, setShowFilters] = useState(false);
  const [jobStatusFilter, setJobStatusFilter] = useState('ALL');

  const {
    totals = {},
    conversionRates = { denominators: {} },
    jobsByStatus = {},
    applicationsByStatus = {},
    interviewsByStatus = {},
    interviewsByMode = {},
    employmentsByStatus = {},
    offerSalaryByCurrency = [],
    jobPerformance = [],
    activitySeries = [],
    recentInterviews = [],
  } = data || {};

  const filteredJobPerformance = useMemo(() => {
    if (jobStatusFilter === 'ALL') return jobPerformance;
    return jobPerformance.filter((j) => j.status === jobStatusFilter);
  }, [jobPerformance, jobStatusFilter]);

  if (!data) return null;

  const jobStatusSegments = Object.entries(jobsByStatus || {}).map(([status, count]) => ({
    label: formatEnumLabel(status, t),
    count,
    color: JOB_STATUS_COLORS[status] || '#64748B',
  }));

  const appStatusItems = Object.entries(applicationsByStatus || {}).map(([status, count]) => ({
    label: formatEnumLabel(status, t),
    count,
  }));

  const interviewModeItems = Object.entries(interviewsByMode || {}).map(([mode, count]) => ({
    label: formatEnumLabel(mode, t),
    count,
  }));

  const employmentItems = Object.entries(employmentsByStatus || {}).map(([status, count]) => ({
    label: formatEnumLabel(status, t),
    count,
    colorClass: status === 'CANCELLED' ? 'bg-red-500' : 'bg-emerald-600',
  }));

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label={t('residualUi.recruiterAnalyticsSectionsAria', 'Recruiter analytics sections')}
          className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1"
        >
          {RECRUITER_ANALYTICS_SECTIONS.map((section) => {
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
              label={t('analyticsUi.jobsCreated', 'Jobs Created')}
              value={totals.jobsAllTime ?? 0}
              helper={`${totals.publishedJobsCount ?? 0} published · ${totals.jobsInRange ?? 0} in period`}
              icon={Briefcase}
            />
            <StatCard
              label={t('analyticsUi.activeFilledVacancies', 'Active / Filled Vacancies')}
              value={`${totals.activeVacancies ?? 0} / ${totals.filledVacancies ?? 0}`}
              helper={
                totals.vacancyFillRatePct !== null
                  ? `${totals.vacancyFillRatePct}% fill rate across ${totals.totalVacancies ?? 0} slots`
                  : 'No vacancy slots created yet'
              }
              icon={CheckCircle2}
            />
            <StatCard
              label={t('analyticsUi.appsReceived', 'Applications Received')}
              value={totals.applicationsInRange ?? 0}
              helper={`${totals.applicationsAllTime ?? 0} total · ${totals.interviewsInRange ?? 0} interviews`}
              icon={Users}
            />
            <StatCard
              label={t('analyticsUi.offersConfirmedHires', 'Offers & Confirmed Hires')}
              value={`${totals.offersInRange ?? 0} / ${totals.joinedOrCompletedInRange ?? 0}`}
              helper={`Offers / confirmed in ${dateRangeLabel}`}
              icon={TrendingUp}
            />
          </div>

          <TimeSeriesBarChart
            title={t('analyticsUi.recruitmentActivity', 'Recruitment Activity Over Time')}
            subtitle={`Applications received, job listings created, and offers issued (${dateRangeLabel}).`}
            buckets={activitySeries}
            series={[
              { key: 'applications', label: 'Applications', color: '#0A66C2' },
              { key: 'jobsCreated', label: 'Jobs Created', color: '#64748B' },
              { key: 'offers', label: 'Offers', color: '#059669' },
            ]}
          />

          <div className="flex items-start gap-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-4 py-3 text-xs text-[var(--ws-text-muted)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ws-accent-text)]" aria-hidden="true" />
            <p>
              <strong className="text-[var(--ws-text)]">{t('analyticsUi.dataScopeLabel', 'Data Scope:')}</strong> Reflects job listings owned by your recruiter account and related applications, interviews, and hiring records under RLS.
            </p>
          </div>
        </div>
      ) : null}

      {/* SECTION: JOB PERFORMANCE */}
      {activeSection === 'performance' ? (
        <div className="space-y-5" role="tabpanel" aria-label={t('residualUi.jobPerformanceTabAria', 'Job Performance')}>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] p-3">
            <p className="text-xs font-medium text-[var(--ws-text-secondary)]">
              Showing {filteredJobPerformance.length} job postings ({dateRangeLabel})
            </p>
            <div className="flex items-center gap-2">
              <label htmlFor="recruiter-job-status-filter" className="text-xs text-[var(--ws-text-muted)]">
                Job Status:
              </label>
              <select
                id="recruiter-job-status-filter"
                value={jobStatusFilter}
                onChange={(e) => setJobStatusFilter(e.target.value)}
                className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-2.5 py-1 text-xs text-[var(--ws-text)] focus:border-[var(--ws-accent)] focus:outline-none"
              >
                <option value="ALL">{t('analyticsUi.allStatuses', 'All Statuses')}</option>
                {Object.keys(jobsByStatus).map((status) => (
                  <option key={status} value={status}>
                    {formatEnumLabel(status, t)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <DonutBreakdownChart
            title={t('analyticsUi.yourJobsByStatus', 'Your Jobs by Status')}
            subtitle={`Current distribution across ${totals.jobsAllTime ?? 0} owned job listings.`}
            segments={jobStatusSegments}
            centerLabel={t('analyticsUi.jobsCenter', 'Jobs')}
          />

          <Card>
            <CardHeader
              title={t('analyticsUi.jobPostingPerf', 'Job Posting Performance')}
              subtitle={`Applications, interviews, and offers received per listing (${dateRangeLabel}).`}
              action={
                <Link to="/recruiter/jobs" className="text-xs font-semibold text-[var(--ws-accent-text)] hover:underline">
                  Manage Jobs →
                </Link>
              }
            />

            {filteredJobPerformance.length === 0 ? (
              <p className="mt-4 rounded-lg border border-dashed border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-4 py-6 text-center text-xs text-[var(--ws-text-muted)]">
                No job listings match this filter.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full divide-y divide-[var(--ws-border)] text-start text-xs">
                  <thead>
                    <tr className="bg-[var(--ws-surface-subtle)] text-[var(--ws-text-muted)]">
                      <th scope="col" className="px-3 py-2.5 text-start font-semibold">{t('analyticsUi.jobTitleCol', 'Job Title')}</th>
                      <th scope="col" className="px-3 py-2.5 text-start font-semibold">{t('adminPanel.statusCol', 'Status')}</th>
                      <th scope="col" className="px-3 py-2.5 text-end font-semibold">{t('analyticsUi.vacanciesCol', 'Vacancies (Filled/Total)')}</th>
                      <th scope="col" className="px-3 py-2.5 text-end font-semibold">{t('analyticsUi.appsCol', 'Apps')}</th>
                      <th scope="col" className="px-3 py-2.5 text-end font-semibold">{t('analyticsExtra.sections.interviews', 'Interviews')}</th>
                      <th scope="col" className="px-3 py-2.5 text-end font-semibold">{t('analyticsUi.offersCol', 'Offers')}</th>
                      <th scope="col" className="px-3 py-2.5 text-end font-semibold">{t('analyticsUi.hiresCol', 'Hires')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ws-border-subtle)]">
                    {filteredJobPerformance.map((job) => (
                      <tr key={job.id} className="hover:bg-[var(--ws-surface-subtle)]">
                        <td className="px-3 py-2.5 font-medium text-[var(--ws-text)]">
                          <Link to={`/jobs/${job.id}`} className="hover:text-[var(--ws-accent-text)] hover:underline">
                            {job.title}
                          </Link>
                          {job.category ? (
                            <span className="block text-[11px] font-normal text-[var(--ws-text-muted)]">
                              {job.category}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant={job.status === 'PUBLISHED' ? 'success' : 'neutral'}>
                            {formatEnumLabel(job.status)}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-end text-[var(--ws-text-secondary)]">
                          {job.filledVacancies} / {job.vacancies}
                        </td>
                        <td className="px-3 py-2.5 text-end font-semibold text-[var(--ws-text)]">
                          {job.applicationsCount}
                        </td>
                        <td className="px-3 py-2.5 text-end text-[var(--ws-text-secondary)]">
                          {job.interviewsCount}
                        </td>
                        <td className="px-3 py-2.5 text-end text-[var(--ws-text-secondary)]">
                          {job.offersCount}
                        </td>
                        <td className="px-3 py-2.5 text-end font-semibold text-[var(--ws-success-text)]">
                          {job.hiresCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* SECTION: APPLICATIONS */}
      {activeSection === 'applications' ? (
        <div className="space-y-5" role="tabpanel" aria-label={t('residualUi.applicationsTabAria', 'Applications')}>
          <Card>
            <CardHeader
              title={t('analyticsUi.hiringFunnel', 'Hiring Funnel & Conversion Rates')}
              subtitle={`Calculated from applications and offers recorded in ${dateRangeLabel}.`}
            />
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-4">
                <p className="text-xs font-medium text-[var(--ws-text-muted)]">{t('analyticsUi.shortlistRate', 'Shortlist / Interview Rate')}</p>
                <p className="mt-1.5 text-2xl font-bold text-[var(--ws-text)]">
                  {conversionRates.screenOrInterviewPct !== null
                    ? `${conversionRates.screenOrInterviewPct}%`
                    : 'N/A'}
                </p>
                <p className="mt-1 text-[11px] text-[var(--ws-text-muted)]">
                  Of {conversionRates.denominators?.applications ?? 0} applications in period
                </p>
              </div>
              <div className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-4">
                <p className="text-xs font-medium text-[var(--ws-text-muted)]">{t('analyticsUi.appToOfferRate', 'Application-to-Offer Rate')}</p>
                <p className="mt-1.5 text-2xl font-bold text-[var(--ws-accent-text)]">
                  {conversionRates.offerFromApplicationPct !== null
                    ? `${conversionRates.offerFromApplicationPct}%`
                    : 'N/A'}
                </p>
                <p className="mt-1 text-[11px] text-[var(--ws-text-muted)]">
                  {totals.offersInRange ?? 0} offers from {conversionRates.denominators?.applications ?? 0} apps
                </p>
              </div>
              <div className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-4">
                <p className="text-xs font-medium text-[var(--ws-text-muted)]">{t('analyticsUi.offerJoinRate', 'Offer Confirmation & Join Rate')}</p>
                <p className="mt-1.5 text-2xl font-bold text-[var(--ws-success-text)]">
                  {conversionRates.hireAcceptancePct !== null
                    ? `${conversionRates.hireAcceptancePct}%`
                    : 'N/A'}
                </p>
                <p className="mt-1 text-[11px] text-[var(--ws-text-muted)]">
                  {totals.joinedOrCompletedInRange ?? 0} confirmed/joined of {conversionRates.denominators?.offers ?? 0} offers
                </p>
              </div>
            </div>
          </Card>

          <HorizontalBarBreakdown
            title={t('residualUi.appsByStatusTitle', 'Applications by Status')}
            subtitle={`Statuses across ${totals.applicationsInRange ?? 0} applications received in period.`}
            items={appStatusItems}
            emptyText={t('residualUi.noAppsInPeriod', 'No applications received in this period.')}
          />
        </div>
      ) : null}

      {/* SECTION: INTERVIEWS */}
      {activeSection === 'interviews' ? (
        <div className="space-y-5" role="tabpanel" aria-label={t('residualUi.interviewsTabAria', 'Interviews')}>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label={t('analyticsUi.interviewsScheduled', 'Interviews Scheduled')} value={totals.interviewsInRange ?? 0} helper={dateRangeLabel} />
            <StatCard label={t('analyticsUi.upcomingScheduled', 'Upcoming / Scheduled')} value={interviewsByStatus.SCHEDULED || 0} helper="Open interviews" />
            <StatCard label={t('analyticsUi.completed', 'Completed')} value={interviewsByStatus.COMPLETED || 0} helper="Finished interviews" />
          </div>

          <HorizontalBarBreakdown
            title={t('residualUi.interviewModesTitle', 'Interview Modes')}
            subtitle={t('residualUi.interviewModesSub', 'Distribution by interview channel in period.')}
            items={interviewModeItems}
            emptyText={t('residualUi.noInterviewsScheduledRange', 'No interviews scheduled in this date range.')}
          />

          <Card>
            <CardHeader title={t('residualUi.recentCandidateInterviewsTitle', 'Recent Candidate Interviews')} subtitle={`Scheduled across your jobs in ${dateRangeLabel}.`} />
            {recentInterviews.length === 0 ? (
              <p className="mt-4 rounded-lg border border-dashed border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] px-4 py-6 text-center text-xs text-[var(--ws-text-muted)]">
                No interviews recorded in this period.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--ws-border-subtle)] text-xs">
                {recentInterviews.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div>
                      <p className="font-semibold text-[var(--ws-text)]">
                        {formatEnumLabel(item.interview_mode || 'INTERVIEW', t)} Session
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

      {/* SECTION: HIRING OUTCOMES */}
      {activeSection === 'hiring' ? (
        <div className="space-y-5" role="tabpanel" aria-label={t('residualUi.hiringOutcomesTabAria', 'Hiring Outcomes')}>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label={t('analyticsUi.totalVacancies', 'Total Vacancies')} value={totals.totalVacancies ?? 0} helper={`${totals.activeVacancies ?? 0} active`} />
            <StatCard label={t('dashboardExtra.filledVacancies', 'Filled Vacancies')} value={totals.filledVacancies ?? 0} helper={totals.vacancyFillRatePct !== null ? `${totals.vacancyFillRatePct}% fill rate` : 'N/A'} />
            <StatCard label={t('analyticsUi.confirmedHires', 'Confirmed Hires')} value={totals.joinedOrCompletedInRange ?? 0} helper={dateRangeLabel} />
          </div>

          <HorizontalBarBreakdown
            title={t('residualUi.empRecordsByStatusTitle', 'Employment Records by Status')}
            subtitle={t('residualUi.empRecordsByStatusSub', 'Hiring offers and employment lifecycle progress in period.')}
            items={employmentItems}
            emptyText={t('residualUi.noEmpOffersIssued', 'No employment offers issued in this period.')}
          />

          {offerSalaryByCurrency.length > 0 ? (
            <Card>
              <CardHeader
                title={t('residualUi.agreedCompByCurrencyTitle', 'Agreed Offer Compensation by Currency')}
                subtitle={t('residualUi.agreedCompByCurrencySub', 'Grouped strictly by currency code without cross-currency conversion.')}
              />
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {offerSalaryByCurrency.map((group) => (
                  <div
                    key={group.currencyCode}
                    className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3 text-xs"
                  >
                    <p className="font-semibold text-[var(--ws-text)]">
                      {group.currencyCode} ({group.count} {group.count === 1 ? 'offer' : 'offers'})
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
        </div>
      ) : null}
    </div>
  );
}
