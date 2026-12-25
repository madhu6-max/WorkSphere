import { useState } from 'react';
import {
  Briefcase,
  FileText,
  Handshake,
  Info,
  ShieldAlert,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { ADMIN_ANALYTICS_SECTIONS } from '../../job-seeker/utils/analyticsUtils';
import { cn } from '../../../shared/utils/cn';
import { formatEnumLabel, formatSalaryRange } from '../../../shared/utils/formatters';
import {
  localizeCountryName,
  localizeJobCategory,
} from '../../../shared/utils/referenceLocalization';
import { StatCard } from '../../../shared/components/cards/StatCard';
import { Badge } from '../../../shared/components/common/Badge';
import { Button } from '../../../shared/components/common/Button';
import { Card, CardHeader } from '../../../shared/components/common/Card';
import {
  DonutBreakdownChart,
  HorizontalBarBreakdown,
  TimeSeriesBarChart,
} from '../../../shared/components/analytics/AnalyticsCharts';

const ADMIN_JOB_STATUS_COLORS = {
  PUBLISHED: '#059669',
  DRAFT: '#64748B',
  PAUSED: '#D97706',
  FILLED: '#0A66C2',
  CLOSED: '#475569',
  EXPIRED: '#DC2626',
};

/**
 * Single-view Platform Admin Analytics & Insights workspace with transparent
 * PLATFORM_WIDE vs RLS_SCOPED reporting and semantic Light/Dark tokens.
 */
export function AdminAnalyticsPanel({
  data,
  dateRangeLabel,
  filterBar = null,
  initialSection = 'overview',
}) {
  const { t, language } = useLanguage();
  const [activeSection, setActiveSection] = useState(
    ADMIN_ANALYTICS_SECTIONS.some((s) => s.key === initialSection)
      ? initialSection
      : 'overview'
  );
  const [showFilters, setShowFilters] = useState(false);

  if (!data) return null;

  const isPlatformWide = data.scope === 'PLATFORM_WIDE';
  const jobsByStatus = data.jobs?.byStatus || {};

  const jobStatusSegments = ['PUBLISHED', 'DRAFT', 'EXPIRED', 'FILLED', 'PAUSED', 'CLOSED'].map(
    (status) => ({
      label: formatEnumLabel(status, t),
      count: jobsByStatus[status] || 0,
      color: ADMIN_JOB_STATUS_COLORS[status] || '#64748B',
    })
  );

  const appStatusItems = Object.entries(data.applications?.byStatus || {}).map(
    ([status, count]) => ({
      label: formatEnumLabel(status, t),
      count,
    })
  );

  const employmentItems = Object.entries(data.employments?.byStatus || {}).map(
    ([status, count]) => ({
      label: formatEnumLabel(status, t),
      count,
      colorClass: status === 'CANCELLED' ? 'bg-red-500' : 'bg-emerald-600',
    })
  );

  const moderationItems = [
    {
      label: `Pending Job Reports (${data.moderation?.reportsByStatus?.PENDING || 0} pending / ${
        Object.values(data.moderation?.reportsByStatus || {}).reduce((a, b) => a + b, 0)
      } total)`,
      count: data.moderation?.reportsByStatus?.PENDING || 0,
      colorClass: 'bg-amber-600',
    },
    {
      label: `Pending Verifications (${data.moderation?.verificationsByStatus?.PENDING || 0} pending)`,
      count: data.moderation?.verificationsByStatus?.PENDING || 0,
      colorClass: 'bg-[#0A66C2]',
    },
    {
      label: `Open / Escalated Disputes (${
        (data.moderation?.disputesByStatus?.OPEN || 0) +
        (data.moderation?.disputesByStatus?.UNDER_REVIEW || 0) +
        (data.moderation?.disputesByStatus?.WAITING_FOR_RESPONSE || 0) +
        (data.moderation?.disputesByStatus?.ESCALATED || 0)
      } active)`,
      count:
        (data.moderation?.disputesByStatus?.OPEN || 0) +
        (data.moderation?.disputesByStatus?.UNDER_REVIEW || 0) +
        (data.moderation?.disputesByStatus?.WAITING_FOR_RESPONSE || 0) +
        (data.moderation?.disputesByStatus?.ESCALATED || 0),
      colorClass: 'bg-red-600',
    },
    {
      label: `Pending Moderation Appeals (${data.moderation?.appealsByStatus?.PENDING || 0} pending)`,
      count: data.moderation?.appealsByStatus?.PENDING || 0,
      colorClass: 'bg-slate-700',
    },
    {
      label: `Flagged Risk / Duplicate Queue (${
        (data.moderation?.riskByStatus?.PENDING || 0) +
        (data.moderation?.duplicatesByStatus?.PENDING || 0)
      } pending)`,
      count:
        (data.moderation?.riskByStatus?.PENDING || 0) +
        (data.moderation?.duplicatesByStatus?.PENDING || 0),
      colorClass: 'bg-slate-500',
    },
  ];

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label={t('residualUi.adminAnalyticsSectionsAria', 'Admin analytics sections')}
          className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1"
        >
          {ADMIN_ANALYTICS_SECTIONS.map((section) => {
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
          <div
            className={cn(
              'flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs',
              isPlatformWide
                ? 'border-[var(--ws-success-border)] bg-[var(--ws-success-bg)] text-[var(--ws-success-text)]'
                : 'border-[var(--ws-warning-border)] bg-[var(--ws-warning-bg)] text-[var(--ws-warning-text)]'
            )}
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              {isPlatformWide ? (
                <>
                  <strong>{t('analyticsUi.platformScopeActive', 'Platform-Wide Admin Scope Active:')}</strong> Metrics aggregated via{' '}
                  <code>GET /api/admin/analytics</code> across platform tables.
                </>
              ) : (
                <>
                  <strong>{t('analyticsUi.rlsScopeOnly', 'RLS-Scoped Client Scope Only:')}</strong> <code>SUPABASE_SERVICE_ROLE_KEY</code> is
                  not configured or unreachable. Rows reflect items visible under Admin RLS.
                </>
              )}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label={t('analyticsUi.registeredUsers', 'Registered Users')}
              value={data.users?.totalRegistered ?? 0}
              helper={`Workers: ${data.users?.workers ?? 0} · Recruiters: ${data.users?.recruiters ?? 0} · Admins: ${data.users?.admins ?? 0}`}
              badge={
                <Badge variant={isPlatformWide ? 'success' : 'warning'}>
                  {isPlatformWide ? 'Platform' : 'RLS Scoped'}
                </Badge>
              }
              icon={Users}
            />
            <StatCard
              label={t('analyticsUi.jobsActiveVacancies', 'Jobs & Active Vacancies')}
              value={`${data.jobs?.total ?? 0} / ${data.jobs?.activeVacancies ?? 0}`}
              helper={`Published: ${jobsByStatus.PUBLISHED || 0} · Draft: ${jobsByStatus.DRAFT || 0}`}
              icon={Briefcase}
            />
            <StatCard
              label={t('analyticsUi.appsInterviews', 'Applications & Interviews')}
              value={data.applications?.inRange ?? 0}
              helper={`${data.applications?.total ?? 0} all-time · ${data.interviews?.inRange ?? 0} interviews`}
              icon={FileText}
            />
            <StatCard
              label={t('analyticsUi.employmentRecords', 'Employment Records')}
              value={data.employments?.inRange ?? 0}
              helper={`${data.employments?.total ?? 0} all-time · ${data.employments?.byStatus?.COMPLETED || 0} completed`}
              icon={Handshake}
            />
          </div>

          <TimeSeriesBarChart
            title={t('admin.analyticsActivityTitle', 'Platform Activity Over Time')}
            subtitle={t(
              'admin.analyticsActivitySub',
              'User registrations, applications submitted, jobs created, and employment records ({range}).',
              { range: dateRangeLabel }
            )}
            buckets={data.activitySeries}
            series={[
              { key: 'registrations', label: t('admin.registrationsSeries', 'Registrations'), color: '#7C3AED' },
              { key: 'applications', label: t('admin.applicationsSeries', 'Applications'), color: '#0A66C2' },
              { key: 'jobsCreated', label: t('admin.jobsCreatedSeries', 'Jobs Created'), color: '#64748B' },
              { key: 'employments', label: t('admin.employmentsSeries', 'Employments'), color: '#059669' },
            ]}
          />
        </div>
      ) : null}

      {/* SECTION: USERS & JOBS */}
      {activeSection === 'users_jobs' ? (
        <div className="space-y-5" role="tabpanel" aria-label={t('residualUi.usersAndJobsTabAria', 'Users and Jobs')}>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label={t('analyticsUi.workers', 'Workers')} value={data.users?.workers ?? 0} helper="Registered worker accounts" />
            <StatCard label={t('analyticsUi.recruiters', 'Recruiters')} value={data.users?.recruiters ?? 0} helper="Registered recruiter accounts" />
            <StatCard label={t('analyticsUi.activeVacancies', 'Active Vacancies')} value={data.jobs?.activeVacancies ?? 0} helper={`Across ${data.jobs?.total ?? 0} total jobs`} />
          </div>

          <DonutBreakdownChart
            title={t('analyticsUi.jobsByStatus', 'Jobs by Status')}
            subtitle={t('analyticsUi.jobsByStatusSub', 'Published, draft, expired, filled, paused, and closed jobs.')}
            segments={jobStatusSegments}
            centerLabel={t('analyticsUi.jobsCenter', 'Jobs')}
          />
        </div>
      ) : null}

      {/* SECTION: APPLICATIONS & HIRING */}
      {activeSection === 'hiring' ? (
        <div className="space-y-5" role="tabpanel" aria-label={t('residualUi.appsAndHiringTabAria', 'Applications and Hiring')}>
          <div className="grid gap-5 md:grid-cols-2">
            <HorizontalBarBreakdown
              title={t('analyticsUi.appsInPeriod', 'Applications in Period')}
              subtitle={`Status distribution across ${data.applications?.inRange ?? 0} applications.`}
              items={appStatusItems}
              emptyText={t('analyticsUi.noAppsInRange', 'No visible applications in this date range.')}
            />
            <HorizontalBarBreakdown
              title={t('analyticsUi.hiringLifecycle', 'Hiring & Employment Lifecycle')}
              subtitle={`Employment status split in ${dateRangeLabel}.`}
              items={employmentItems}
              emptyText={t('analyticsUi.noEmploymentInRange', 'No visible employment records in this date range.')}
            />
          </div>

          {(data.employments?.byCurrency || []).length > 0 ? (
            <Card>
              <CardHeader
                title={t('analyticsUi.compByCurrency', 'Employment Compensation Summary (By Currency)')}
                subtitle={t('analyticsUi.compByCurrencySub', 'Separated by currency_code — raw amounts are never mixed or compared across currencies.')}
              />
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.employments.byCurrency.map((group) => (
                  <div
                    key={group.currencyCode}
                    className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3 text-xs"
                  >
                    <p className="font-semibold text-[var(--ws-text)]">
                      {group.currencyCode} ({group.count} {group.count === 1 ? 'record' : 'records'})
                    </p>
                    <p className="mt-1 text-[var(--ws-text-secondary)]">
                      Avg:{' '}
                      <strong>
                        {formatSalaryRange({
                          salaryMin: group.average,
                          salaryMax: group.average,
                          currencyCode: group.currencyCode,
                        })}
                      </strong>
                      {' · '}Range:{' '}
                      {formatSalaryRange({
                        salaryMin: group.min,
                        salaryMax: group.max,
                        currencyCode: group.currencyCode,
                      })}
                    </p>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* SECTION: TRUST & MODERATION */}
      {activeSection === 'moderation' ? (
        <div className="space-y-5" role="tabpanel" aria-label={t('residualUi.trustAndModTabAria', 'Trust and Moderation')}>
          <HorizontalBarBreakdown
            title={t('analyticsUi.reportsModQueues', 'Reports & Moderation Queues')}
            subtitle={t('analyticsUi.reportsModSub', 'Current unresolved moderation and dispute workloads.')}
            items={moderationItems}
            emptyText={t('analyticsUi.noOpenModeration', 'No open moderation items currently visible.')}
          />

          <Card>
            <CardHeader
              title={t('analyticsUi.detailedModTitle', 'Detailed Trust, Safety & Verification Breakdown')}
              subtitle={t('analyticsUi.detailedModSub', 'All accessible moderation record statuses.')}
              action={<ShieldAlert className="h-4 w-4 text-[var(--ws-text-muted)]" aria-hidden="true" />}
            />
            <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3">
                <p className="font-semibold text-[var(--ws-text)]">{t('analyticsUi.jobReports', 'Job Reports')}</p>
                <p className="mt-1 text-[var(--ws-text-secondary)]">
                  Pending: {data.moderation?.reportsByStatus?.PENDING || 0} · Under Review:{' '}
                  {data.moderation?.reportsByStatus?.UNDER_REVIEW || 0} · Resolved:{' '}
                  {data.moderation?.reportsByStatus?.RESOLVED || 0} · Dismissed:{' '}
                  {data.moderation?.reportsByStatus?.DISMISSED || 0}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3">
                <p className="font-semibold text-[var(--ws-text)]">
                  {t('admin.verificationsTab', 'Verifications')}
                </p>
                <p className="mt-1 text-[var(--ws-text-secondary)]">
                  Pending: {data.moderation?.verificationsByStatus?.PENDING || 0} · Verified:{' '}
                  {data.moderation?.verificationsByStatus?.VERIFIED || 0} · Rejected:{' '}
                  {data.moderation?.verificationsByStatus?.REJECTED || 0}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3">
                <p className="font-semibold text-[var(--ws-text)]">{t('analyticsUi.empDisputes', 'Employment Disputes')}</p>
                <p className="mt-1 text-[var(--ws-text-secondary)]">
                  Open: {data.moderation?.disputesByStatus?.OPEN || 0} · Escalated:{' '}
                  {data.moderation?.disputesByStatus?.ESCALATED || 0} · Resolved:{' '}
                  {data.moderation?.disputesByStatus?.RESOLVED || 0}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface-subtle)] p-3">
                <p className="font-semibold text-[var(--ws-text)]">{t('analyticsUi.appealsRisk', 'Appeals & Risk')}</p>
                <p className="mt-1 text-[var(--ws-text-secondary)]">
                  Appeals Pending: {data.moderation?.appealsByStatus?.PENDING || 0} · High Risk Pending:{' '}
                  {data.moderation?.riskByStatus?.PENDING || 0}
                </p>
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {/* SECTION: GEOGRAPHY & CATEGORIES */}
      {activeSection === 'geography' ? (
        <div className="grid gap-5 md:grid-cols-2" role="tabpanel" aria-label={t('residualUi.geoAndCategoriesTabAria', 'Geography and Categories')}>
          <HorizontalBarBreakdown
            title={t('analyticsUi.jobsByCountry', 'Job Distribution by Country')}
            subtitle={`Jobs created in ${dateRangeLabel} grouped by country_code.`}
            items={(data.countryDistribution || []).map((item) => ({
              ...item,
              label: item.countryCode
                ? localizeCountryName(item.countryCode, language, item.label)
                : item.label,
            }))}
            barColorClass="bg-slate-600"
            emptyText={t('analyticsUi.noCountryData', 'No jobs with country data in this date range.')}
          />
          <HorizontalBarBreakdown
            title={t('analyticsUi.jobsByCategory', 'Job Distribution by Category')}
            subtitle={`Jobs created in ${dateRangeLabel} grouped by job_categories / custom_category.`}
            items={(data.categoryDistribution || []).map((item) => ({
              ...item,
              label: item.categoryObj
                ? localizeJobCategory(item.categoryObj, language).name
                : localizeJobCategory({ name: item.label }, language).name || item.label,
            }))}
            barColorClass="bg-[var(--ws-accent)]"
            emptyText={t('analyticsUi.noCategoryData', 'No categorized jobs in this date range.')}
          />
        </div>
      ) : null}
    </div>
  );
}
